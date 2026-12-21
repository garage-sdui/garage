package dev.garage.vehicles;

import graphql.language.StringValue;
import graphql.schema.Coercing;
import graphql.schema.GraphQLScalarType;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.boot.autoconfigure.graphql.GraphQlSourceBuilderCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.graphql.execution.RuntimeWiringConfigurer;

/**
 * What makes this service a federation subgraph: the schema the team publishes (graph/schema.graphql) is the
 * one this service answers with, plus the two fields a gateway asks every subgraph for,
 * `_service { sdl }` (what is your schema?) and `_entities` (give me these objects by their keys).
 */
@Configuration
public class Federation {
  private static final Pattern LINK = Pattern.compile("(?m)^extend schema @link\\(.*\\)\\s*$");
  private static final Pattern KEYED = Pattern.compile("(?m)^type (\\w+)[^{]*@key");

  static final String DIRECTIVES = """
      directive @key(fields: String!, resolvable: Boolean = true) repeatable on OBJECT | INTERFACE
      directive @shareable repeatable on OBJECT | FIELD_DEFINITION
      directive @external on OBJECT | FIELD_DEFINITION
      directive @requires(fields: String!) on FIELD_DEFINITION
      directive @provides(fields: String!) on FIELD_DEFINITION
      directive @override(from: String!) on FIELD_DEFINITION
      directive @inaccessible on FIELD_DEFINITION | OBJECT | INTERFACE | UNION | ARGUMENT_DEFINITION | SCALAR | ENUM | ENUM_VALUE | INPUT_OBJECT | INPUT_FIELD_DEFINITION
      directive @tag(name: String!) repeatable on FIELD_DEFINITION | OBJECT | INTERFACE | UNION | ARGUMENT_DEFINITION | SCALAR | ENUM | ENUM_VALUE | INPUT_OBJECT | INPUT_FIELD_DEFINITION
      """;

  /** The schema as the team publishes it. */
  static String published() {
    try (InputStream in = Federation.class.getResourceAsStream("/schema.graphql")) {
      if (in == null) throw new IllegalStateException("graph/schema.graphql is not in the build.");
      return new String(in.readAllBytes(), StandardCharsets.UTF_8);
    } catch (IOException e) {
      throw new IllegalStateException(e);
    }
  }

  static List<String> keyedTypes(String sdl) {
    List<String> names = new ArrayList<>();
    Matcher m = KEYED.matcher(sdl);
    while (m.find()) names.add(m.group(1));
    return names;
  }

  /** What this service builds its schema from: the published schema, the directives it uses, and the federation fields. */
  static String runtime(String published) {
    String keyed = String.join(" | ", keyedTypes(published));
    return LINK.matcher(published).replaceAll("") + "\n" + DIRECTIVES + """

        scalar _Any
        type _Service { sdl: String! }
        union _Entity = %s
        extend type Query {
          _entities(representations: [_Any!]!): [_Entity]!
          _service: _Service!
        }
        """.formatted(keyed);
  }

  private static final GraphQLScalarType ANY = GraphQLScalarType.newScalar().name("_Any").coercing(new Coercing<Object, Object>() {
    @Override
    public Object serialize(Object input) {
      return input;
    }

    @Override
    public Object parseValue(Object input) {
      return input;
    }

    @Override
    public Object parseLiteral(Object input) {
      return input instanceof StringValue s ? s.getValue() : input;
    }
  }).build();

  @Bean
  GraphQlSourceBuilderCustomizer federationSchema() {
    return builder -> builder.schemaResources(new ByteArrayResource(runtime(published()).getBytes(StandardCharsets.UTF_8), "federated-schema.graphqls"));
  }

  @Bean
  RuntimeWiringConfigurer federationWiring(VehicleGraph graph, VehicleService service) {
    String sdl = published();
    return wiring -> wiring
        .scalar(ANY)
        .type("Query", t -> t
            .dataFetcher("_service", env -> Map.of("sdl", sdl))
            .dataFetcher("_entities", env -> entities(env.getArgument("representations"), graph, service)))
        .type("_Entity", t -> t.typeResolver(env -> env.getSchema().getObjectType(env.getObject() instanceof Driver ? "Driver" : "Vehicle")));
  }

  /** Objects other subgraphs ask for by key. A person gets only what they may see, and nothing for a key they may not use. */
  static List<Object> entities(List<Map<String, Object>> representations, VehicleGraph graph, VehicleService service) {
    Who who = Who.current();
    Set<String> known = new LinkedHashSet<>(List.of("Vehicle", "Driver"));
    List<Object> out = new ArrayList<>();
    for (Map<String, Object> rep : representations) {
      String type = String.valueOf(rep.get("__typename"));
      String id = String.valueOf(rep.get("id"));
      if (!known.contains(type)) throw new IllegalArgumentException("This subgraph has no " + type + ".");
      if ("Vehicle".equals(type)) out.add(graph.visible(who.require("vehicles:read"), id).orElse(null));
      else out.add(service.driver(who.require("drivers:read").tenant(), id).orElse(null));
    }
    return out;
  }
}
