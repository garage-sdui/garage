package dev.garage.vehicles;

/** One vehicle of one business. The version changes with every change, so two people editing at once are told. */
public record Vehicle(
    String id, String tenant, String vin, String name, String make, String model, int year,
    String status, int odometer, String driverId, int version, double costPerMile) {

  /** The one rule for the vehicle list's search box and status filter: name, VIN, make or model, any case. */
  public boolean matches(String search, String wantedStatus) {
    String wanted = search == null ? "" : search.trim().toLowerCase();
    boolean found = wanted.isEmpty() || (name + " " + vin + " " + make + " " + model).toLowerCase().contains(wanted);
    return found && (wantedStatus == null || wantedStatus.isEmpty() || status.equals(wantedStatus));
  }

  public Vehicle withDriver(String driverId) {
    return new Vehicle(id, tenant, vin, name, make, model, year, status, odometer, driverId, version + 1, costPerMile);
  }

  /** Retired, with no driver: a retired vehicle cannot have one, and its driver is free for another. */
  public Vehicle retired() {
    return new Vehicle(id, tenant, vin, name, make, model, year, "retired", odometer, null, version + 1, costPerMile);
  }
}
