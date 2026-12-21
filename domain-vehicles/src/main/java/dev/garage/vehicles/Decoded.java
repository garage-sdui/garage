package dev.garage.vehicles;

/** What a VIN says about a vehicle. `recorded` is true when the decoder could not be reached and a saved answer was used. */
public record Decoded(String make, String model, int year, String bodyClass, String fuel, String cylinders, String doors, String drive, boolean recorded) {}
