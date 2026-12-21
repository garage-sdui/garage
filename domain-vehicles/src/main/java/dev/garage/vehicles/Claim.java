package dev.garage.vehicles;

/** The outcome of claiming an idempotency key before a change runs. */
public sealed interface Claim {
  /** This is the first press: run the change. */
  record Claimed() implements Claim {}

  /** The first press is still being handled. */
  record Busy() implements Claim {}

  /** The key was used with other values. */
  record Different() implements Claim {}

  /** The key finished before: this is what it answered. */
  record Done(String body) implements Claim {}
}
