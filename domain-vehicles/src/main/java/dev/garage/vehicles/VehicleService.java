package dev.garage.vehicles;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;

/** The business rules of vehicles and drivers. Nothing here knows about GraphQL or about which database holds the data. */
@Service
public class VehicleService {
  private static final Pattern DRIVER_ID = Pattern.compile("^[A-Za-z0-9_-]{1,64}$");
  private static final String CHANGED = "Someone changed this. Load it again.";

  private final Store store;
  private final VinDecoder decoder;
  private final ObjectMapper json = new ObjectMapper();

  public VehicleService(Store store, VinDecoder decoder) {
    this.store = store;
    this.decoder = decoder;
  }

  public Page<Vehicle> vehicles(String tenant, String search, String status, int first, String after) {
    return store.listVehicles(tenant, search, status, clamp(first), offset(after));
  }

  public Optional<Vehicle> vehicle(String tenant, String id) {
    return store.getVehicle(tenant, id);
  }

  public Optional<Vehicle> vehicleOf(String tenant, String sub) {
    return store.vehicleOfSub(tenant, sub);
  }

  /** A driver's list: their own vehicle, if it matches the same search and filter a manager's list uses. */
  public Page<Vehicle> vehiclesOf(String tenant, String sub, String search, String status) {
    return new Page<>(vehicleOf(tenant, sub).filter(v -> v.matches(search, status)).map(List::of).orElse(List.of()), null);
  }

  public Page<Driver> drivers(String tenant, int first, String after) {
    return store.listDrivers(tenant, clamp(first), offset(after));
  }

  public Optional<Driver> driver(String tenant, String id) {
    return store.getDriver(tenant, id);
  }

  public Optional<Decoded> decode(String vin) {
    return decoder.decode(vin == null ? "" : vin.trim().toUpperCase());
  }

  static int clamp(int first) {
    return Math.max(1, Math.min(first, 50));
  }

  static int offset(String after) {
    try {
      return after == null || after.isBlank() ? 0 : Math.max(0, Integer.parseInt(after));
    } catch (NumberFormatException e) {
      return 0;
    }
  }

  /** Adds a vehicle. The same idempotency key twice runs once; the same key with other values is refused. */
  public Result add(String tenant, String vin, String name, Integer odometer, String idempotencyKey) {
    String hash = hash(vin + "|" + name + "|" + odometer);
    boolean keyed = idempotencyKey != null && !idempotencyKey.isBlank();
    if (keyed) {
      Claim claim = store.claimKey(tenant, "/vehicles", idempotencyKey, hash);
      if (claim instanceof Claim.Different) return Result.refused("_", "That key was used with different values.");
      if (claim instanceof Claim.Busy) return Result.refused("_", "The first press is still being handled.");
      if (claim instanceof Claim.Done done) return remembered(done.body());
    }
    Result out;
    try {
      out = addNow(tenant, vin, name, odometer);
    } catch (RuntimeException e) {
      if (keyed) store.releaseKey(tenant, "/vehicles", idempotencyKey);
      throw e;
    }
    if (keyed) {
      // Only what worked is kept. A refusal changed nothing, so the same form may be sent again, corrected, with the same key.
      if (out.vehicle() != null) store.finishKey(tenant, "/vehicles", idempotencyKey, hash, remember(out));
      else store.releaseKey(tenant, "/vehicles", idempotencyKey);
    }
    return out;
  }

  private Result addNow(String tenant, String vin, String name, Integer odometer) {
    List<Problem> problems = new ArrayList<>();
    String clean = vin == null ? "" : vin.trim().toUpperCase();
    if (!VinDecoder.VIN.matcher(clean).matches()) problems.add(new Problem("vin", "A VIN is 17 letters and numbers, without I, O or Q."));
    else if (store.vinExists(tenant, clean)) problems.add(new Problem("vin", "This VIN is already added."));
    if (odometer != null && odometer < 0) problems.add(new Problem("odometer", "The odometer must be a number, zero or more."));
    Optional<Decoded> decoded = problems.isEmpty() ? decoder.decode(clean) : Optional.empty();
    if (problems.isEmpty() && decoded.isEmpty()) problems.add(new Problem("vin", "We could not find this VIN. Check it and try again."));
    if (!problems.isEmpty()) return Result.refused(problems);
    Decoded d = decoded.get();
    String label = name == null || name.isBlank() ? d.year() + " " + d.make() + " " + d.model() : name.trim();
    Vehicle vehicle = new Vehicle("v" + UUID.randomUUID().toString().substring(0, 6), tenant, clean, label, d.make(), d.model(), d.year(), "active", odometer == null ? 0 : odometer, null, 1, 0.5);
    // Two people adding the same VIN at once: the database's own condition decides.
    if (!store.addVehicle(vehicle)) return Result.refused("vin", "This VIN is already added.");
    return Result.ok(vehicle);
  }

  public Result retire(String tenant, String id, Integer expectedVersion) {
    return switch (store.retire(tenant, id, expectedVersion)) {
      case NOT_FOUND -> Result.refused("_", "No such vehicle.");
      case CONFLICT -> Result.refused("_", CHANGED);
      case RETIRED -> Result.ok(store.getVehicle(tenant, id).orElseThrow());
    };
  }

  /** Puts a driver in a vehicle, or takes the driver out (no driverId). */
  public Result assign(String tenant, String vehicleId, String driverId, Integer expectedVersion) {
    String wanted = driverId == null || driverId.isBlank() ? null : driverId;
    if (wanted != null && !DRIVER_ID.matcher(wanted).matches()) return Result.refused("driverId", "Choose a driver from the list.");
    Optional<Vehicle> found = store.getVehicle(tenant, vehicleId);
    if (found.isEmpty()) return Result.refused("_", "No such vehicle.");
    Vehicle vehicle = found.get();
    if ("retired".equals(vehicle.status())) return Result.refused("_", "A retired vehicle cannot have a driver.");
    if (wanted != null) {
      Optional<Driver> next = store.getDriver(tenant, wanted);
      if (next.isEmpty()) return Result.refused("driverId", "We could not find that driver.");
      Driver d = next.get();
      if (d.vehicleId() != null && !d.vehicleId().equals(vehicleId)) return Result.refused("driverId", d.name() + " already has a vehicle. Take them out of it first.");
    }
    if (!store.assign(vehicle, wanted, expectedVersion)) return Result.refused("_", CHANGED);
    return Result.ok(store.getVehicle(tenant, vehicleId).orElseThrow());
  }

  private static String hash(String text) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  private String remember(Result result) {
    try {
      return json.writeValueAsString(result.vehicle());
    } catch (JsonProcessingException e) {
      throw new IllegalStateException(e);
    }
  }

  private Result remembered(String body) {
    try {
      return Result.ok(json.readValue(body, Vehicle.class));
    } catch (JsonProcessingException e) {
      throw new IllegalStateException(e);
    }
  }
}
