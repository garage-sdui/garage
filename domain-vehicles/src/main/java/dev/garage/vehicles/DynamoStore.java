package dev.garage.vehicles;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.dynamodb.model.AttributeDefinition;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.BillingMode;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;
import software.amazon.awssdk.services.dynamodb.model.CreateTableRequest;
import software.amazon.awssdk.services.dynamodb.model.DeleteItemRequest;
import software.amazon.awssdk.services.dynamodb.model.DescribeTableRequest;
import software.amazon.awssdk.services.dynamodb.model.GetItemRequest;
import software.amazon.awssdk.services.dynamodb.model.KeySchemaElement;
import software.amazon.awssdk.services.dynamodb.model.KeyType;
import software.amazon.awssdk.services.dynamodb.model.Put;
import software.amazon.awssdk.services.dynamodb.model.PutItemRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryResponse;
import software.amazon.awssdk.services.dynamodb.model.ResourceInUseException;
import software.amazon.awssdk.services.dynamodb.model.ResourceNotFoundException;
import software.amazon.awssdk.services.dynamodb.model.ReturnValue;
import software.amazon.awssdk.services.dynamodb.model.ScalarAttributeType;
import software.amazon.awssdk.services.dynamodb.model.ScanRequest;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItem;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItemsRequest;
import software.amazon.awssdk.services.dynamodb.model.TransactionCanceledException;
import software.amazon.awssdk.services.dynamodb.model.Update;
import software.amazon.awssdk.services.dynamodb.model.UpdateItemRequest;

/**
 * This team's own DynamoDB (its own container, on the team's private network). One table:
 *   T#&lt;business&gt; / V#&lt;id&gt;        a vehicle          T#&lt;business&gt; / D#&lt;id&gt;      a driver
 *   T#&lt;business&gt; / VIN#&lt;vin&gt;     a lock so a business cannot add one VIN twice
 *   T#&lt;business&gt;#KEY#&lt;path&gt; / &lt;key&gt;   what a finished request answered, for idempotency
 * A business's data is one partition, so a list is one Query and never reads another business's items.
 */
public class DynamoStore implements Store {
  private final DynamoDbClient db;
  private final String table;

  public DynamoStore(DynamoDbClient db, String table) {
    this.db = db;
    this.table = table;
  }

  private static String pk(String tenant) {
    return "T#" + tenant;
  }

  private static AttributeValue s(String value) {
    return value == null ? AttributeValue.builder().nul(true).build() : AttributeValue.builder().s(value).build();
  }

  private static AttributeValue n(Number value) {
    return AttributeValue.builder().n(String.valueOf(value)).build();
  }

  private static String str(Map<String, AttributeValue> item, String name) {
    AttributeValue v = item.get(name);
    return v == null || Boolean.TRUE.equals(v.nul()) ? null : v.s();
  }

  private static int num(Map<String, AttributeValue> item, String name) {
    return (int) Double.parseDouble(item.get(name).n());
  }

  private static Map<String, AttributeValue> key(String pk, String sk) {
    return Map.of("pk", s(pk), "sk", s(sk));
  }

  @Override
  public void migrate() {
    for (int attempt = 1; ; attempt++) {
      try {
        db.describeTable(DescribeTableRequest.builder().tableName(table).build());
        break;
      } catch (ResourceNotFoundException e) {
        try {
          db.createTable(CreateTableRequest.builder().tableName(table).billingMode(BillingMode.PAY_PER_REQUEST)
              .attributeDefinitions(AttributeDefinition.builder().attributeName("pk").attributeType(ScalarAttributeType.S).build(), AttributeDefinition.builder().attributeName("sk").attributeType(ScalarAttributeType.S).build())
              .keySchema(KeySchemaElement.builder().attributeName("pk").keyType(KeyType.HASH).build(), KeySchemaElement.builder().attributeName("sk").keyType(KeyType.RANGE).build()).build());
        } catch (ResourceInUseException ignored) {
          // Someone else made it first.
        }
      } catch (RuntimeException e) {
        if (attempt >= 40) throw e;
        sleep(1000);
      }
    }
    if (db.scan(ScanRequest.builder().tableName(table).limit(1).build()).count() > 0) return;
    long seq = System.currentTimeMillis();
    for (Vehicle v : SeedData.vehicles()) addVehicle(v, seq++);
    for (Driver d : SeedData.drivers()) db.putItem(PutItemRequest.builder().tableName(table).item(driverItem(d)).build());
  }

  private static void sleep(long ms) {
    try {
      Thread.sleep(ms);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
    }
  }

  private static Map<String, AttributeValue> vehicleItem(Vehicle v, long seq) {
    Map<String, AttributeValue> item = new HashMap<>(key(pk(v.tenant()), "V#" + v.id()));
    item.put("seq", n(seq));
    item.put("id", s(v.id()));
    item.put("tenant", s(v.tenant()));
    item.put("vin", s(v.vin()));
    item.put("name", s(v.name()));
    item.put("make", s(v.make()));
    item.put("model", s(v.model()));
    item.put("year", n(v.year()));
    item.put("status", s(v.status()));
    item.put("odometer", n(v.odometer()));
    item.put("driverId", s(v.driverId()));
    item.put("version", n(v.version()));
    item.put("costPerMile", n(v.costPerMile()));
    return item;
  }

  private static Map<String, AttributeValue> driverItem(Driver d) {
    Map<String, AttributeValue> item = new HashMap<>(key(pk(d.tenant()), "D#" + d.id()));
    item.put("id", s(d.id()));
    item.put("tenant", s(d.tenant()));
    item.put("name", s(d.name()));
    item.put("licenseNumber", s(d.licenseNumber()));
    item.put("sub", s(d.sub()));
    item.put("vehicleId", s(d.vehicleId()));
    return item;
  }

  private static Vehicle vehicleOf(Map<String, AttributeValue> i) {
    return new Vehicle(str(i, "id"), str(i, "tenant"), str(i, "vin"), str(i, "name"), str(i, "make"), str(i, "model"), num(i, "year"), str(i, "status"), num(i, "odometer"), str(i, "driverId"), num(i, "version"), Double.parseDouble(i.get("costPerMile").n()));
  }

  private static Driver driverOf(Map<String, AttributeValue> i) {
    return new Driver(str(i, "id"), str(i, "tenant"), str(i, "name"), str(i, "licenseNumber"), str(i, "sub"), str(i, "vehicleId"));
  }

  private List<Map<String, AttributeValue>> all(String tenant, String prefix) {
    List<Map<String, AttributeValue>> out = new ArrayList<>();
    Map<String, AttributeValue> start = null;
    do {
      QueryResponse r = db.query(QueryRequest.builder().tableName(table).consistentRead(true)
          .keyConditionExpression("pk = :p AND begins_with(sk, :s)")
          .expressionAttributeValues(Map.of(":p", s(pk(tenant)), ":s", s(prefix)))
          .exclusiveStartKey(start == null || start.isEmpty() ? null : start).build());
      out.addAll(r.items());
      start = r.hasLastEvaluatedKey() ? r.lastEvaluatedKey() : null;
    } while (start != null);
    return out;
  }

  @Override
  public Page<Vehicle> listVehicles(String tenant, String search, String status, int first, int after) {
    List<Vehicle> rows = all(tenant, "V#").stream()
        .sorted(Comparator.comparingDouble((Map<String, AttributeValue> i) -> Double.parseDouble(i.get("seq").n())))
        .map(DynamoStore::vehicleOf)
        .filter(v -> v.matches(search, status))
        .toList();
    return MemoryStore.slice(rows, first, after);
  }

  @Override
  public Optional<Vehicle> getVehicle(String tenant, String id) {
    Map<String, AttributeValue> item = db.getItem(GetItemRequest.builder().tableName(table).consistentRead(true).key(key(pk(tenant), "V#" + id)).build()).item();
    return item == null || item.isEmpty() ? Optional.empty() : Optional.of(vehicleOf(item));
  }

  @Override
  public Optional<Vehicle> vehicleOfSub(String tenant, String sub) {
    return all(tenant, "D#").stream().map(DynamoStore::driverOf)
        .filter(d -> sub.equals(d.sub()) && d.vehicleId() != null).findFirst()
        .flatMap(d -> getVehicle(tenant, d.vehicleId()));
  }

  @Override
  public boolean vinExists(String tenant, String vin) {
    Map<String, AttributeValue> item = db.getItem(GetItemRequest.builder().tableName(table).consistentRead(true).key(key(pk(tenant), "VIN#" + vin)).build()).item();
    return item != null && !item.isEmpty();
  }

  @Override
  public boolean addVehicle(Vehicle vehicle) {
    return addVehicle(vehicle, System.currentTimeMillis());
  }

  private boolean addVehicle(Vehicle v, long seq) {
    Map<String, AttributeValue> lock = new HashMap<>(key(pk(v.tenant()), "VIN#" + v.vin()));
    lock.put("vehicleId", s(v.id()));
    try {
      db.transactWriteItems(TransactWriteItemsRequest.builder().transactItems(
          TransactWriteItem.builder().put(Put.builder().tableName(table).item(lock).conditionExpression("attribute_not_exists(pk)").build()).build(),
          TransactWriteItem.builder().put(Put.builder().tableName(table).item(vehicleItem(v, seq)).conditionExpression("attribute_not_exists(pk)").build()).build()).build());
      return true;
    } catch (TransactionCanceledException e) {
      return false;
    }
  }

  @Override
  public RetireOutcome retire(String tenant, String id, Integer expectedVersion) {
    Optional<Vehicle> found = getVehicle(tenant, id);
    if (found.isEmpty()) return RetireOutcome.NOT_FOUND;
    String driverId = found.get().driverId();
    // The version in the condition makes this safe when two people press the button at once. The driver is taken
    // out in the same transaction, so a retired vehicle never holds one (the condition: still the same driver).
    Map<String, AttributeValue> values = new HashMap<>(Map.of(":retired", s("retired"), ":one", n(1), ":none", s(null)));
    if (expectedVersion != null) values.put(":expected", n(expectedVersion));
    String sameDriver;
    if (driverId == null) sameDriver = "(attribute_not_exists(driverId) OR driverId = :none)";
    else {
      values.put(":d", s(driverId));
      sameDriver = "driverId = :d";
    }
    List<TransactWriteItem> items = new ArrayList<>();
    items.add(TransactWriteItem.builder().update(Update.builder().tableName(table).key(key(pk(tenant), "V#" + id))
        .updateExpression("SET #s = :retired, driverId = :none, version = version + :one")
        .conditionExpression("attribute_exists(pk) AND " + sameDriver + (expectedVersion == null ? "" : " AND version = :expected"))
        .expressionAttributeNames(Map.of("#s", "status")).expressionAttributeValues(values).build()).build());
    if (driverId != null) {
      items.add(TransactWriteItem.builder().update(Update.builder().tableName(table).key(key(pk(tenant), "D#" + driverId))
          .updateExpression("SET vehicleId = :none").conditionExpression("vehicleId = :v")
          .expressionAttributeValues(Map.of(":none", s(null), ":v", s(id))).build()).build());
    }
    try {
      db.transactWriteItems(TransactWriteItemsRequest.builder().transactItems(items).build());
      return RetireOutcome.RETIRED;
    } catch (TransactionCanceledException e) {
      return RetireOutcome.CONFLICT;
    }
  }

  @Override
  public Optional<Driver> getDriver(String tenant, String id) {
    Map<String, AttributeValue> item = db.getItem(GetItemRequest.builder().tableName(table).consistentRead(true).key(key(pk(tenant), "D#" + id)).build()).item();
    return item == null || item.isEmpty() ? Optional.empty() : Optional.of(driverOf(item));
  }

  @Override
  public Page<Driver> listDrivers(String tenant, int first, int after) {
    List<Driver> rows = all(tenant, "D#").stream().map(DynamoStore::driverOf).sorted(Comparator.comparing(Driver::id)).toList();
    return MemoryStore.slice(rows, first, after);
  }

  @Override
  public boolean assign(Vehicle vehicle, String driverId, Integer expectedVersion) {
    String tenant = vehicle.tenant();
    List<TransactWriteItem> items = new ArrayList<>();
    Map<String, AttributeValue> vehicleValues = new HashMap<>(Map.of(":d", s(driverId), ":one", n(1), ":retired", s("retired")));
    if (expectedVersion != null) vehicleValues.put(":expected", n(expectedVersion));
    items.add(TransactWriteItem.builder().update(Update.builder().tableName(table).key(key(pk(tenant), "V#" + vehicle.id()))
        .updateExpression("SET driverId = :d, version = version + :one")
        .conditionExpression(expectedVersion == null ? "attribute_exists(pk) AND #s <> :retired" : "attribute_exists(pk) AND #s <> :retired AND version = :expected")
        .expressionAttributeNames(Map.of("#s", "status")).expressionAttributeValues(vehicleValues).build()).build());
    if (vehicle.driverId() != null && !vehicle.driverId().equals(driverId)) {
      items.add(TransactWriteItem.builder().update(Update.builder().tableName(table).key(key(pk(tenant), "D#" + vehicle.driverId()))
          .updateExpression("SET vehicleId = :none").conditionExpression("vehicleId = :v")
          .expressionAttributeValues(Map.of(":none", s(null), ":v", s(vehicle.id()))).build()).build());
    }
    if (driverId != null && !driverId.equals(vehicle.driverId())) {
      items.add(TransactWriteItem.builder().update(Update.builder().tableName(table).key(key(pk(tenant), "D#" + driverId))
          .updateExpression("SET vehicleId = :v")
          // Free: never had a vehicle, had one taken away (null), or already this one.
          .conditionExpression("attribute_exists(pk) AND (attribute_not_exists(vehicleId) OR vehicleId = :none OR vehicleId = :v)")
          .expressionAttributeValues(Map.of(":v", s(vehicle.id()), ":none", s(null))).build()).build());
    }
    try {
      db.transactWriteItems(TransactWriteItemsRequest.builder().transactItems(items).build());
      return true;
    } catch (TransactionCanceledException e) {
      return false;
    }
  }

  private static String keyPk(String tenant, String path) {
    return pk(tenant) + "#KEY#" + path;
  }

  private static long ttl() {
    return System.currentTimeMillis() / 1000 + 86_400;
  }

  @Override
  public Claim claimKey(String tenant, String path, String key, String hash) {
    Map<String, AttributeValue> item = new HashMap<>(key(keyPk(tenant, path), key));
    item.put("hash", s(hash));
    item.put("state", s("pending"));
    item.put("ttl", n(ttl()));
    try {
      db.putItem(PutItemRequest.builder().tableName(table).item(item).conditionExpression("attribute_not_exists(pk)").build());
      return new Claim.Claimed();
    } catch (ConditionalCheckFailedException ignored) {
      // Claimed before: see by whom.
    }
    Map<String, AttributeValue> held = db.getItem(GetItemRequest.builder().tableName(table).consistentRead(true).key(key(keyPk(tenant, path), key)).build()).item();
    if (held == null || held.isEmpty()) return new Claim.Busy();
    if (!hash.equals(str(held, "hash"))) return new Claim.Different();
    return "done".equals(str(held, "state")) ? new Claim.Done(str(held, "body")) : new Claim.Busy();
  }

  @Override
  public void finishKey(String tenant, String path, String key, String hash, String body) {
    Map<String, AttributeValue> item = new HashMap<>(key(keyPk(tenant, path), key));
    item.put("hash", s(hash));
    item.put("state", s("done"));
    item.put("body", s(body));
    item.put("ttl", n(ttl()));
    db.putItem(PutItemRequest.builder().tableName(table).item(item).build());
  }

  @Override
  public void releaseKey(String tenant, String path, String key) {
    db.deleteItem(DeleteItemRequest.builder().tableName(table).key(key(keyPk(tenant, path), key)).build());
  }
}
