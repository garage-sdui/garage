package dev.garage.vehicles;

import java.util.List;

/** Made-up vehicles and drivers, apart by business. Real VINs are used so the decoder has answers. */
public final class SeedData {
  private SeedData() {}

  private static Vehicle v(String id, String tenant, String vin, String make, String model, int year, String status, int odometer, String driverId, double costPerMile) {
    return new Vehicle(id, tenant, vin, year + " " + make + " " + model, make, model, year, status, odometer, driverId, 1, costPerMile);
  }

  public static List<Vehicle> vehicles() {
    return List.of(
        v("v1", "northside", "1FTFW1ET5DFC10312", "Ford", "F-150", 2013, "active", 98210, "d1", 0.62),
        v("v2", "northside", "5YJSA1E26HF000337", "Tesla", "Model S", 2017, "in_service", 64500, "d2", 0.31),
        v("v3", "northside", "1HGCM82633A004352", "Honda", "Accord", 2003, "active", 181400, null, 0.44),
        v("v4", "harbor", "1FTFW1ET5DFC10399", "Ford", "Transit", 2022, "active", 22100, "d3", 0.55),
        v("v5", "harbor", "5YJSA1E26HF000338", "Tesla", "Model 3", 2021, "active", 40300, null, 0.29));
  }

  public static List<Driver> drivers() {
    return List.of(
        new Driver("d1", "northside", "Lee Carter", "TX-48210937", "lee", "v1"),
        new Driver("d2", "northside", "Robin Park", "TX-77120456", null, "v2"),
        new Driver("d4", "northside", "Sam Ortiz", "TX-60418835", null, null),
        new Driver("d3", "harbor", "Noor Haddad", "TX-31550278", null, "v4"));
  }
}
