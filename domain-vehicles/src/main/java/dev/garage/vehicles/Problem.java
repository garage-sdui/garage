package dev.garage.vehicles;

/** Something a person can fix: which field, and what to do. */
public record Problem(String field, String message) {}
