package dev.garage.__name__;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.asyncDispatch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

/** Asks the real graph over HTTP, as the gateway would, with a token for each person. */
@SpringBootTest(properties = {"garage.nhtsa-offline=true", "management.tracing.enabled=false"})
@AutoConfigureMockMvc
@ActiveProfiles("memory")
class GraphApiTest {
  @Autowired MockMvc mvc;
  final ObjectMapper json = new ObjectMapper();

  static final String[] READER = {"__name__:read"};

  /** The answer to one GraphQL request, made with the token of one person. */
  JsonNode ask(String sub, String tenant, String[] permissions, String query, Map<String, Object> variables) throws Exception {
    MvcResult started = mvc.perform(post("/graphql").contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("query", query, "variables", variables)))
            .with(jwt().jwt(j -> j.subject(sub).claim("tenant", tenant).claim("name", sub).claim("permissions", List.of(permissions)))))
        .andReturn();
    MvcResult done = started.getRequest().isAsyncStarted() ? mvc.perform(asyncDispatch(started)).andReturn() : started;
    return json.readTree(done.getResponse().getContentAsString());
  }

  @Test
  void aBusinessSeesItsOwnItemsOnly() throws Exception {
    JsonNode out = ask("dana", "northside", READER, "{ __name__Items(first: 10) { rows { id name } next } }", Map.of());
    assertThat(out.has("errors")).as(out.toString()).isFalse();
    assertThat(out.at("/data/__name__Items/rows")).extracting(r -> r.get("id").asText()).containsExactly("1", "2");
    assertThat(ask("priya", "harbor", READER, "{ __name__Items(first: 10) { rows { id } } }", Map.of()).at("/data/__name__Items/rows")).extracting(r -> r.get("id").asText()).containsExactly("3");
  }

  @Test
  void refusesWithACodeWhenThePermissionIsMissing() throws Exception {
    JsonNode out = ask("nobody", "northside", new String[0], "{ __name__Items(first: 5) { rows { id } } }", Map.of());
    assertThat(out.at("/errors/0/extensions/code").asText()).isEqualTo("FORBIDDEN");
  }

  @Test
  void answersTheFederationQuestions() throws Exception {
    JsonNode service = ask("dana", "northside", READER, "{ _service { sdl } }", Map.of());
    assertThat(service.at("/data/_service/sdl").asText()).contains("type __Name__Item @key");
    JsonNode out = ask("dana", "northside", READER, "query($r: [_Any!]!) { _entities(representations: $r) { ... on __Name__Item { id name } } }", Map.of("r", List.of(Map.of("__typename", "__Name__Item", "id", "2"))));
    assertThat(out.at("/data/_entities/0/name").asText()).isEqualTo("Second item");
  }

  @Test
  void refusesARequestWithoutAToken() throws Exception {
    mvc.perform(post("/graphql").contentType(MediaType.APPLICATION_JSON).content("{\"query\":\"{ __typename }\"}"))
        .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isUnauthorized());
  }
}
