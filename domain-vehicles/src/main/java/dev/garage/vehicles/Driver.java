package dev.garage.vehicles;

/** A driver of one business. `sub` is who they sign in as, when they have an account. */
public record Driver(String id, String tenant, String name, String licenseNumber, String sub, String vehicleId) {

  public Driver withVehicle(String vehicleId) {
    return new Driver(id, tenant, name, licenseNumber, sub, vehicleId);
  }
}
