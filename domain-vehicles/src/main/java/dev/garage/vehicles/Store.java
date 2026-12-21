package dev.garage.vehicles;

import java.util.Optional;

/**
 * Where vehicles and drivers live. Every call is for one business (`tenant`): a business's data is one
 * partition, so a list never reads another business's items.
 */
public interface Store {

  /** Makes what the store needs, and puts in the made-up starting data when it is new. Safe on every start. */
  void migrate();

  Page<Vehicle> listVehicles(String tenant, String search, String status, int first, int after);

  Optional<Vehicle> getVehicle(String tenant, String id);

  Optional<Vehicle> vehicleOfSub(String tenant, String sub);

  boolean vinExists(String tenant, String vin);

  /** Adds the vehicle and its VIN lock together, or neither. False when the business already has the VIN. */
  boolean addVehicle(Vehicle vehicle);

  enum RetireOutcome { RETIRED, NOT_FOUND, CONFLICT }

  /** Retires a vehicle. With an expected version, only when nobody changed it since. */
  RetireOutcome retire(String tenant, String id, Integer expectedVersion);

  Optional<Driver> getDriver(String tenant, String id);

  Page<Driver> listDrivers(String tenant, int first, int after);

  /**
   * Puts a driver in a vehicle, or takes the driver out (driverId null). A driver has one vehicle, so the
   * vehicle, the driver and the old driver change together or not at all. False when something changed meanwhile.
   */
  boolean assign(Vehicle current, String driverId, Integer expectedVersion);

  // Idempotency: a key is claimed before the request runs, so two presses at once cannot both run.
  Claim claimKey(String tenant, String path, String key, String hash);

  void finishKey(String tenant, String path, String key, String hash, String body);

  void releaseKey(String tenant, String path, String key);
}
