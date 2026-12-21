package dev.garage.vehicles;

import java.util.Map;
import org.springframework.graphql.server.WebGraphQlInterceptor;
import org.springframework.graphql.server.WebGraphQlRequest;
import org.springframework.graphql.server.WebGraphQlResponse;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;

/** Hands the request's Idempotency-Key header to the mutations, so a double press runs once. */
@Component
public class IdempotencyInterceptor implements WebGraphQlInterceptor {
  @Override
  public Mono<WebGraphQlResponse> intercept(WebGraphQlRequest request, Chain chain) {
    String key = request.getHeaders().getFirst("idempotency-key");
    if (key != null && !key.isBlank()) request.configureExecutionInput((input, builder) -> builder.graphQLContext(Map.of("idempotencyKey", key)).build());
    return chain.next(request);
  }
}
