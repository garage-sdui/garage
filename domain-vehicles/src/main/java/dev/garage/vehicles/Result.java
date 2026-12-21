package dev.garage.vehicles;

import java.util.List;

/** What a change answers: the vehicle, or the problems that stopped it. */
public record Result(Vehicle vehicle, List<Problem> problems) {
  public static Result ok(Vehicle vehicle) {
    return new Result(vehicle, List.of());
  }

  public static Result refused(String field, String message) {
    return new Result(null, List.of(new Problem(field, message)));
  }

  public static Result refused(List<Problem> problems) {
    return new Result(null, problems);
  }
}
