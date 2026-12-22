package dev.garage.__name__;

import static org.assertj.core.api.Assertions.assertThat;

import graphql.schema.GraphQLSchema;
import graphql.schema.idl.RuntimeWiring;
import graphql.schema.idl.SchemaGenerator;
import graphql.schema.idl.SchemaParser;
import org.junit.jupiter.api.Test;

class FederationTest {
  @Test
  void theServiceAnswersWithThePublishedSchemaPlusTheFederationFields() {
    String published = Federation.published();
    assertThat(published).contains("extend schema @link").doesNotContain("_entities(");
    String runtime = Federation.runtime(published);
    GraphQLSchema schema = new SchemaGenerator().makeExecutableSchema(new SchemaParser().parse(runtime), RuntimeWiring.MOCKED_WIRING);
    assertThat(schema.getQueryType().getFieldDefinition("_entities")).isNotNull();
    assertThat(schema.getQueryType().getFieldDefinition("__name__Items")).isNotNull();
    assertThat(Federation.keyedTypes(published)).contains("__Name__Item");
  }
}
