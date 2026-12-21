package dev.garage.vehicles;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class VehicleServiceTest {
  // Real VINs whose decoded answers are recorded in src/main/resources, so no outside call is needed.
  static final String FORD = "1FTFW1ET5DFC10312";
  static final String TESLA = "5YJSA1E26HF000337";
  static final String HONDA = "1HGCM82633A004352";

  VehicleService service;
  Store store;

  @BeforeEach
  void start() throws Exception {
    store = new MemoryStore();
    store.migrate();
    service = new VehicleService(store, new VinDecoder(true));
  }

  @Test
  void aBusinessSeesItsOwnVehiclesOnly() {
    Page<Vehicle> mine = service.vehicles("northside", null, null, 50, null);
    assertThat(mine.rows()).isNotEmpty().allMatch(v -> v.tenant().equals("northside"));
    assertThat(service.vehicles("harbor", null, null, 50, null).rows()).allMatch(v -> v.tenant().equals("harbor"));
    assertThat(service.vehicle("harbor", "v1")).isEmpty();
  }

  @Test
  void listsInPagesAndFilters() {
    Page<Vehicle> first = service.vehicles("northside", null, null, 2, null);
    assertThat(first.rows()).hasSize(2);
    assertThat(first.next()).isEqualTo("2");
    Page<Vehicle> second = service.vehicles("northside", null, null, 2, first.next());
    assertThat(second.rows()).hasSize(1);
    assertThat(second.next()).isNull();
    assertThat(service.vehicles("northside", "tesla", null, 50, null).rows()).extracting(Vehicle::id).containsExactly("v2");
    assertThat(service.vehicles("northside", null, "in_service", 50, null).rows()).extracting(Vehicle::id).containsExactly("v2");
  }

  @Test
  void aPageIsNeverBiggerThanFifty() {
    assertThat(VehicleService.clamp(500)).isEqualTo(50);
    assertThat(VehicleService.clamp(0)).isEqualTo(1);
    assertThat(VehicleService.offset("abc")).isZero();
  }

  @Test
  void addsAVehicleFromItsVin() {
    Result out = service.add("harbor", HONDA, null, 1200, null);
    assertThat(out.problems()).isEmpty();
    assertThat(out.vehicle().make()).isEqualTo("Honda");
    assertThat(out.vehicle().tenant()).isEqualTo("harbor");
    assertThat(out.vehicle().odometer()).isEqualTo(1200);
    assertThat(service.vehicle("harbor", out.vehicle().id())).isPresent();
  }

  @Test
  void refusesABadVinAndSaysWhatToDo() {
    Result out = service.add("harbor", "NOT-A-VIN", null, 0, null);
    assertThat(out.vehicle()).isNull();
    assertThat(out.problems()).extracting(Problem::field).containsExactly("vin");
    assertThat(out.problems().get(0).message()).contains("17 letters and numbers");
  }

  @Test
  void refusesAVinThatIsAlreadyAddedButOnlyInTheSameBusiness() {
    assertThat(service.add("northside", FORD, null, 0, null).problems().get(0).message()).contains("already added");
    assertThat(service.add("harbor", FORD, null, 0, null).problems()).isEmpty();
  }

  @Test
  void refusesAVinNobodyCanDecode() {
    assertThat(service.add("harbor", "1M8GDM9AXKP042788", null, 0, null).problems().get(0).message()).contains("could not find");
  }

  @Test
  void refusesANegativeOdometer() {
    assertThat(service.add("harbor", HONDA, null, -5, null).problems()).extracting(Problem::field).containsExactly("odometer");
  }

  @Test
  void theSameKeyTwiceRunsOnce() {
    Result a = service.add("harbor", HONDA, null, 10, "key-1");
    Result b = service.add("harbor", HONDA, null, 10, "key-1");
    assertThat(a.vehicle()).isNotNull();
    assertThat(b.vehicle().id()).isEqualTo(a.vehicle().id());
    assertThat(service.vehicles("harbor", "accord", null, 50, null).rows()).hasSize(1);
  }

  @Test
  void theSameKeyWithOtherValuesIsRefused() {
    service.add("harbor", HONDA, null, 10, "key-2");
    Result other = service.add("harbor", TESLA, null, 10, "key-2");
    assertThat(other.vehicle()).isNull();
    assertThat(other.problems().get(0).message()).contains("different values");
  }

  @Test
  void aRefusedRequestDoesNotUseUpItsKey() {
    assertThat(service.add("harbor", "BAD", null, 0, "key-3").vehicle()).isNull();
    assertThat(service.add("harbor", HONDA, null, 0, "key-3").vehicle()).isNotNull();
  }

  @Test
  void putsADriverInAVehicleAndTakesThemOut() {
    Result put = service.assign("northside", "v3", "d4", null);
    assertThat(put.vehicle().driverId()).isEqualTo("d4");
    assertThat(put.vehicle().version()).isEqualTo(2);
    assertThat(service.driver("northside", "d4").orElseThrow().vehicleId()).isEqualTo("v3");
    Result out = service.assign("northside", "v3", null, null);
    assertThat(out.vehicle().driverId()).isNull();
    assertThat(service.driver("northside", "d4").orElseThrow().vehicleId()).isNull();
  }

  @Test
  void movingADriverFreesTheirOldVehicle() {
    Result moved = service.assign("northside", "v3", "d1", null);
    assertThat(moved.problems().get(0).message()).contains("Lee Carter already has a vehicle");
    service.assign("northside", "v1", null, null);
    assertThat(service.assign("northside", "v3", "d1", null).problems()).isEmpty();
    assertThat(service.vehicle("northside", "v1").orElseThrow().driverId()).isNull();
  }

  @Test
  void managersAndDriversSearchTheSameWay() {
    // Name, VIN, make or model, any case, spaces around it ignored: the same rule for both lists.
    assertThat(service.vehicles("northside", "  accord ", null, 10, null).rows()).extracting(Vehicle::id).containsExactly("v3");
    assertThat(service.vehiclesOf("northside", "lee", "  F-150 ", null).rows()).extracting(Vehicle::id).containsExactly("v1");
    assertThat(service.vehiclesOf("northside", "lee", "accord", null).rows()).isEmpty();
  }

  @Test
  void retiringAVehicleFreesItsDriver() {
    assertThat(service.retire("northside", "v1", null).vehicle().driverId()).isNull();
    // Lee drove v1; with it retired, Lee can be given another vehicle.
    assertThat(service.assign("northside", "v3", "d1", null).problems()).isEmpty();
    assertThat(service.vehicle("northside", "v3").orElseThrow().driverId()).isEqualTo("d1");
  }

  @Test
  void refusesWhatCannotWork() {
    assertThat(service.assign("northside", "nope", "d4", null).problems().get(0).message()).contains("No such vehicle");
    assertThat(service.assign("northside", "v3", "zzz", null).problems().get(0).message()).contains("could not find that driver");
    assertThat(service.assign("northside", "v3", "bad id!", null).problems().get(0).message()).contains("Choose a driver");
    assertThat(service.assign("northside", "v3", "d3", null).problems().get(0).message()).contains("could not find");
    service.retire("northside", "v3", null);
    assertThat(service.assign("northside", "v3", "d4", null).problems().get(0).message()).contains("retired vehicle");
  }

  @Test
  void tellsAPersonWhoWasLookingAtAnOldVersion() {
    Result stale = service.assign("northside", "v3", "d4", 99);
    assertThat(stale.problems().get(0).message()).contains("Someone changed this");
    assertThat(service.vehicle("northside", "v3").orElseThrow().driverId()).isNull();
    assertThat(service.retire("northside", "v3", 99).problems().get(0).message()).contains("Someone changed this");
    assertThat(service.retire("northside", "v3", 1).vehicle().status()).isEqualTo("retired");
  }

  @Test
  void aDriverFindsTheirOwnVehicle() {
    Optional<Vehicle> mine = service.vehicleOf("northside", "lee");
    assertThat(mine).isPresent();
    assertThat(mine.get().id()).isEqualTo("v1");
    assertThat(service.vehicleOf("northside", "nobody")).isEmpty();
  }

  @Test
  void decodesVinsInUpperCaseAndMarksRecordedAnswers() {
    Decoded d = service.decode(" " + FORD.toLowerCase() + " ").orElseThrow();
    assertThat(d.make()).isEqualTo("Ford");
    assertThat(d.recorded()).isTrue();
    assertThat(service.decode("short")).isEmpty();
  }
}
