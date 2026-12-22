package dev.garage.__name__;

/** A person asked for something they may not have. Answered as a GraphQL error with a code the gateway understands. */
public class Denied extends RuntimeException {
  private final String code;

  public Denied(String code, String message) {
    super(message);
    this.code = code;
  }

  public String code() {
    return code;
  }

  public static Denied forbidden() {
    return new Denied("FORBIDDEN", "You are not allowed to do that.");
  }

  public static Denied signIn() {
    return new Denied("SIGN_IN_REQUIRED", "Sign in first.");
  }
}
