package dev.garage.vehicles;

import java.util.List;
import java.util.Optional;
import org.springframework.graphql.data.method.annotation.Argument;
import org.springframework.graphql.data.method.annotation.ContextValue;
import org.springframework.graphql.data.method.annotation.MutationMapping;
import org.springframework.graphql.data.method.annotation.QueryMapping;
import org.springframework.graphql.data.method.annotation.SchemaMapping;
import org.springframework.stereotype.Controller;

/** The vehicles part of the graph. Who may see what is decided here, and the business comes from the token. */
@Controller
public class VehicleGraph {
  record AddVehicleInput(String vin, String name, Integer odometer) {}

  record AssignDriverInput(String vehicleId, String driverId, Integer expectedVersion) {}

  record ReleaseDriverInput(String id, Integer expectedVersion) {}

  record RetireVehicleInput(String id, Integer expectedVersion) {}

  private final VehicleService service;

  public VehicleGraph(VehicleService service) {
    this.service = service;
  }

  /** A driver sees their own vehicle only. Whoever may read drivers is a manager, and sees the business's vehicles. */
  private static boolean ownOnly(Who who) {
    return !who.has("drivers:read");
  }

  /** One vehicle, if this person may see it. */
  Optional<Vehicle> visible(Who who, String id) {
    if (ownOnly(who)) return service.vehicleOf(who.tenant(), who.sub()).filter(v -> v.id().equals(id));
    return service.vehicle(who.tenant(), id);
  }

  @QueryMapping
  public Page<Vehicle> vehicles(@Argument String search, @Argument String status, @Argument int first, @Argument String after) {
    Who who = Who.current().require("vehicles:read");
    if (ownOnly(who)) return service.vehiclesOf(who.tenant(), who.sub(), search, status);
    return service.vehicles(who.tenant(), search, status, first, after);
  }

  @QueryMapping
  public Vehicle vehicle(@Argument String id) {
    return visible(Who.current().require("vehicles:read"), id).orElse(null);
  }

  @QueryMapping
  public Vehicle myVehicle() {
    Who who = Who.current().require("vehicles:read");
    return service.vehicleOf(who.tenant(), who.sub()).orElse(null);
  }

  @QueryMapping
  public Decoded decodeVin(@Argument String vin) {
    Who.current().require("vehicles:write");
    return service.decode(vin).orElse(null);
  }

  @QueryMapping
  public Page<Driver> drivers(@Argument int first, @Argument String after) {
    return service.drivers(Who.current().require("drivers:read").tenant(), first, after);
  }

  @QueryMapping
  public Driver driver(@Argument String id) {
    return service.driver(Who.current().require("drivers:read").tenant(), id).orElse(null);
  }

  @MutationMapping
  public Result addVehicle(@Argument AddVehicleInput input, @ContextValue(required = false) String idempotencyKey) {
    Who who = Who.current().require("vehicles:write");
    return service.add(who.tenant(), input.vin(), input.name(), input.odometer(), idempotencyKey);
  }

  /** Moving a driver is a manager's job: it changes a vehicle and reads the business's drivers. */
  @MutationMapping
  public Result assignDriver(@Argument AssignDriverInput input) {
    Who who = Who.current().require("vehicles:write").require("drivers:read");
    return service.assign(who.tenant(), input.vehicleId(), input.driverId(), input.expectedVersion());
  }

  @MutationMapping
  public Result releaseDriver(@Argument ReleaseDriverInput input) {
    Who who = Who.current().require("vehicles:write").require("drivers:read");
    return service.assign(who.tenant(), input.id(), null, input.expectedVersion());
  }

  @MutationMapping
  public Result retireVehicle(@Argument RetireVehicleInput input) {
    Who who = Who.current().require("vehicles:write");
    return service.retire(who.tenant(), input.id(), input.expectedVersion());
  }

  // Only managers see costs; everyone else gets an empty field, not an error.
  @SchemaMapping(typeName = "Vehicle", field = "costPerMile")
  public Double costPerMile(Vehicle vehicle) {
    return ownOnly(Who.current()) ? null : vehicle.costPerMile();
  }

  @SchemaMapping(typeName = "Vehicle", field = "specs")
  public Decoded specs(Vehicle vehicle) {
    return service.decode(vehicle.vin()).orElse(null);
  }

  @SchemaMapping(typeName = "Vehicle", field = "driver")
  public Driver driver(Vehicle vehicle) {
    Who who = Who.current();
    if (vehicle.driverId() == null || !who.has("drivers:read")) return null;
    return service.driver(who.tenant(), vehicle.driverId()).orElse(null);
  }

  @SchemaMapping(typeName = "Driver", field = "licenseNumber")
  public String licenseNumber(Driver driver) {
    return Who.current().has("drivers:license") ? driver.licenseNumber() : null;
  }

  @SchemaMapping(typeName = "Driver", field = "vehicle")
  public Vehicle vehicle(Driver driver) {
    Who who = Who.current();
    if (driver.vehicleId() == null || !who.has("vehicles:read")) return null;
    return service.vehicle(who.tenant(), driver.vehicleId()).orElse(null);
  }
}
