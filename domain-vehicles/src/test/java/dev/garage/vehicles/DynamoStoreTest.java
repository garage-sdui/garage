package dev.garage.vehicles;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;

/**
 * The rules that live in the database's own conditions, against a real DynamoDB (DynamoDB Local). Runs only when
 * DYNAMO_TEST_ENDPOINT names one, for example in CI next to a DynamoDB Local container:
 *   DYNAMO_TEST_ENDPOINT=http://localhost:8000 mvn test
 * Each run uses its own table.
 */
@EnabledIfEnvironmentVariable(named = "DYNAMO_TEST_ENDPOINT", matches = ".+")
class DynamoStoreTest {

  private VehicleService service;

  @BeforeEach
  void freshTable() {
    DynamoDbClient db = DynamoDbClient.builder()
        .region(Region.US_EAST_1)
        .httpClient(UrlConnectionHttpClient.create())
        .endpointOverride(URI.create(System.getenv("DYNAMO_TEST_ENDPOINT")))
        .credentialsProvider(StaticCredentialsProvider.create(AwsBasicCredentials.create("local", "local")))
        .build();
    DynamoStore store = new DynamoStore(db, "vehicles_test_" + System.nanoTime());
    store.migrate();
    service = new VehicleService(store, null);
  }

  @Test
  void retiringAVehicleFreesItsDriverInTheSameWrite() {
    assertThat(service.retire("northside", "v1", null).vehicle().driverId()).isNull();
    assertThat(service.driver("northside", "d1").orElseThrow().vehicleId()).isNull();
    // Lee drove v1; with it retired, Lee can be given another vehicle.
    assertThat(service.assign("northside", "v3", "d1", null).problems()).isEmpty();
    assertThat(service.vehicle("northside", "v3").orElseThrow().driverId()).isEqualTo("d1");
  }

  @Test
  void retiringAVehicleWithNoDriverWorksAndAnOldVersionIsRefused() {
    assertThat(service.retire("northside", "v3", 99).problems().get(0).message()).contains("Someone changed this");
    assertThat(service.retire("northside", "v3", 1).vehicle().status()).isEqualTo("retired");
  }

  @Test
  void managersSearchByNameVinMakeOrModel() {
    assertThat(service.vehicles("northside", "  accord ", null, 10, null).rows()).extracting(Vehicle::id).containsExactly("v3");
  }
}
