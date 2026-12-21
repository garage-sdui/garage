package dev.garage.vehicles;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/** The same rules as the DynamoDB store, in memory. The service's own tests use it, so they need no database. */
public class MemoryStore implements Store {
  private final Map<String, Vehicle> vehicles = new LinkedHashMap<>();
  private final Map<String, Driver> drivers = new LinkedHashMap<>();
  private final Map<String, String> vins = new LinkedHashMap<>();
  private final Map<String, String[]> keys = new LinkedHashMap<>(); // hash, state, body

  private static String at(String tenant, String id) {
    return tenant + "/" + id;
  }

  @Override
  public synchronized void migrate() {
    if (!vehicles.isEmpty()) return;
    SeedData.vehicles().forEach(this::addVehicle);
    SeedData.drivers().forEach(d -> drivers.put(at(d.tenant(), d.id()), d));
  }

  @Override
  public synchronized Page<Vehicle> listVehicles(String tenant, String search, String status, int first, int after) {
    List<Vehicle> rows = vehicles.values().stream()
        .filter(v -> v.tenant().equals(tenant))
        .filter(v -> v.matches(search, status))
        .toList();
    return slice(rows, first, after);
  }

  static <T> Page<T> slice(List<T> rows, int first, int after) {
    int from = Math.min(after, rows.size());
    int to = Math.min(from + first, rows.size());
    return new Page<>(new ArrayList<>(rows.subList(from, to)), to < rows.size() ? String.valueOf(to) : null);
  }

  @Override
  public synchronized Optional<Vehicle> getVehicle(String tenant, String id) {
    return Optional.ofNullable(vehicles.get(at(tenant, id)));
  }

  @Override
  public synchronized Optional<Vehicle> vehicleOfSub(String tenant, String sub) {
    return drivers.values().stream()
        .filter(d -> d.tenant().equals(tenant) && sub.equals(d.sub()) && d.vehicleId() != null)
        .findFirst()
        .flatMap(d -> getVehicle(tenant, d.vehicleId()));
  }

  @Override
  public synchronized boolean vinExists(String tenant, String vin) {
    return vins.containsKey(at(tenant, vin));
  }

  @Override
  public synchronized boolean addVehicle(Vehicle vehicle) {
    if (vins.containsKey(at(vehicle.tenant(), vehicle.vin()))) return false;
    vins.put(at(vehicle.tenant(), vehicle.vin()), vehicle.id());
    vehicles.put(at(vehicle.tenant(), vehicle.id()), vehicle);
    return true;
  }

  @Override
  public synchronized RetireOutcome retire(String tenant, String id, Integer expectedVersion) {
    Vehicle v = vehicles.get(at(tenant, id));
    if (v == null) return RetireOutcome.NOT_FOUND;
    if (expectedVersion != null && v.version() != expectedVersion) return RetireOutcome.CONFLICT;
    if (v.driverId() != null) {
      Driver d = drivers.get(at(tenant, v.driverId()));
      if (d != null && id.equals(d.vehicleId())) drivers.put(at(tenant, d.id()), d.withVehicle(null));
    }
    vehicles.put(at(tenant, id), v.retired());
    return RetireOutcome.RETIRED;
  }

  @Override
  public synchronized Optional<Driver> getDriver(String tenant, String id) {
    return Optional.ofNullable(drivers.get(at(tenant, id)));
  }

  @Override
  public synchronized Page<Driver> listDrivers(String tenant, int first, int after) {
    List<Driver> rows = drivers.values().stream().filter(d -> d.tenant().equals(tenant)).sorted(Comparator.comparing(Driver::id)).toList();
    return slice(rows, first, after);
  }

  @Override
  public synchronized boolean assign(Vehicle current, String driverId, Integer expectedVersion) {
    String tenant = current.tenant();
    Vehicle now = vehicles.get(at(tenant, current.id()));
    if (now == null || "retired".equals(now.status())) return false;
    if (expectedVersion != null && now.version() != expectedVersion) return false;
    if (now.driverId() != null && !now.driverId().equals(driverId)) {
      Driver old = drivers.get(at(tenant, now.driverId()));
      if (old != null && current.id().equals(old.vehicleId())) drivers.put(at(tenant, old.id()), old.withVehicle(null));
    }
    if (driverId != null && !driverId.equals(now.driverId())) {
      Driver next = drivers.get(at(tenant, driverId));
      if (next == null || (next.vehicleId() != null && !next.vehicleId().equals(current.id()))) return false;
      drivers.put(at(tenant, driverId), next.withVehicle(current.id()));
    }
    vehicles.put(at(tenant, current.id()), now.withDriver(driverId));
    return true;
  }

  private static String keyOf(String tenant, String path, String key) {
    return tenant + "#" + path + "#" + key;
  }

  @Override
  public synchronized Claim claimKey(String tenant, String path, String key, String hash) {
    String id = keyOf(tenant, path, key);
    String[] held = keys.get(id);
    if (held == null) {
      keys.put(id, new String[] {hash, "pending", null});
      return new Claim.Claimed();
    }
    if (!held[0].equals(hash)) return new Claim.Different();
    return "done".equals(held[1]) ? new Claim.Done(held[2]) : new Claim.Busy();
  }

  @Override
  public synchronized void finishKey(String tenant, String path, String key, String hash, String body) {
    keys.put(keyOf(tenant, path, key), new String[] {hash, "done", body});
  }

  @Override
  public synchronized void releaseKey(String tenant, String path, String key) {
    keys.remove(keyOf(tenant, path, key));
  }
}
