package dev.garage.vehicles;

import static org.assertj.core.api.Assertions.assertThat;

import graphql.schema.GraphQLSchema;
import graphql.schema.GraphQLUnionType;
import graphql.schema.idl.RuntimeWiring;
import graphql.schema.idl.SchemaGenerator;
import graphql.schema.idl.SchemaParser;
import org.junit.jupiter.api.Test;

class FederationTest {
  @Test
  void theSchemaTheTeamPublishesIsTheFileInTheBuild() {
    String sdl = Federation.published();
    assertThat(sdl).contains("extend schema @link").contains("type Vehicle @key(fields: \"id\")").contains("type Mutation");
    assertThat(sdl).doesNotContain("_entities(").doesNotContain("_service:");
  }

  @Test
  void theServiceAnswersWithThatSchemaPlusTheFederationFields() {
    String runtime = Federation.runtime(Federation.published());
    assertThat(runtime).doesNotContain("extend schema @link").contains("_entities(representations: [_Any!]!): [_Entity]!");
    GraphQLSchema schema = new SchemaGenerator().makeExecutableSchema(new SchemaParser().parse(runtime), RuntimeWiring.MOCKED_WIRING);
    assertThat(schema.getQueryType().getFieldDefinition("_entities")).isNotNull();
    assertThat(schema.getQueryType().getFieldDefinition("vehicles")).isNotNull();
    GraphQLUnionType entity = (GraphQLUnionType) schema.getType("_Entity");
    assertThat(entity.getTypes()).extracting(t -> t.getName()).containsExactlyInAnyOrder("Vehicle", "Driver");
  }

  @Test
  void findsTheTypesOtherTeamsCanReachByKey() {
    assertThat(Federation.keyedTypes(Federation.published())).containsExactlyInAnyOrder("Vehicle", "Driver");
  }
}
