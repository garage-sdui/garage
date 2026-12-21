package dev.garage.vehicles;

import graphql.GraphQLError;
import graphql.GraphqlErrorBuilder;
import graphql.schema.DataFetchingEnvironment;
import java.util.Map;
import org.springframework.graphql.execution.DataFetcherExceptionResolverAdapter;
import org.springframework.graphql.execution.ErrorType;
import org.springframework.stereotype.Component;

/** A refusal is an error with a code (FORBIDDEN, SIGN_IN_REQUIRED) that the gateway turns into something a person can read. */
@Component
public class GraphErrors extends DataFetcherExceptionResolverAdapter {
  @Override
  protected GraphQLError resolveToSingleError(Throwable error, DataFetchingEnvironment env) {
    if (error instanceof Denied denied) {
      return GraphqlErrorBuilder.newError(env).errorType(ErrorType.FORBIDDEN).message(denied.getMessage()).extensions(Map.of("code", denied.code())).build();
    }
    return null;
  }
}
