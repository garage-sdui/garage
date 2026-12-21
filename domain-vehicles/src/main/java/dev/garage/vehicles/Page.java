package dev.garage.vehicles;

import java.util.List;

/** A page of rows and where the next page starts (null at the end). */
public record Page<T>(List<T> rows, String next) {}
