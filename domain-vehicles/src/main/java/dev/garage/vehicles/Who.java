package dev.garage.vehicles;

import java.util.Collection;
import java.util.List;
import java.util.Set;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;

/**
 * Who is asking, from the token the gateway made for this subgraph. The business comes from the token and nowhere
 * else, so nobody can ask for another business's data.
 */
public record Who(String sub, String tenant, String name, Set<String> permissions) {

  public static Who current() {
    Authentication auth = SecurityContextHolder.getContext().getAuthentication();
    if (!(auth instanceof JwtAuthenticationToken token)) throw Denied.signIn();
    return of(token.getToken());
  }

  static Who of(Jwt jwt) {
    List<String> listed = jwt.getClaimAsStringList("permissions");
    Collection<String> permissions = listed == null ? List.of() : listed;
    String tenant = jwt.getClaimAsString("tenant");
    if (tenant == null || tenant.isBlank()) throw Denied.signIn();
    return new Who(jwt.getSubject(), tenant, jwt.getClaimAsString("name"), Set.copyOf(permissions));
  }

  public boolean has(String permission) {
    return permissions.contains(permission);
  }

  public Who require(String permission) {
    if (!has(permission)) throw Denied.forbidden();
    return this;
  }
}
