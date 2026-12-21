package dev.garage.vehicles;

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

  static final String[] MANAGER = {"vehicles:read", "vehicles:write", "drivers:read", "drivers:license"};
  static final String[] DRIVER = {"vehicles:read"};

  /** The answer to one GraphQL request, made with the token of one person. */
  JsonNode ask(String sub, String tenant, String[] permissions, String query, Map<String, Object> variables) throws Exception {
    MvcResult started = mvc.perform(post("/graphql").contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("query", query, "variables", variables)))
            .with(jwt().jwt(j -> j.subject(sub).claim("tenant", tenant).claim("name", sub).claim("permissions", List.of(permissions)))))
        .andReturn();
    MvcResult done = started.getRequest().isAsyncStarted() ? mvc.perform(asyncDispatch(started)).andReturn() : started;
    return json.readTree(done.getResponse().getContentAsString());
  }

  JsonNode ask(String sub, String tenant, String[] permissions, String query) throws Exception {
    return ask(sub, tenant, permissions, query, Map.of());
  }

  @Test
  void aManagerSeesTheirBusinessAndItsCosts() throws Exception {
    JsonNode out = ask("dana", "northside", MANAGER, "{ vehicles(first: 10) { rows { id costPerMile driver { name licenseNumber } } } }");
    assertThat(out.has("errors")).as(out.toString()).isFalse();
    JsonNode rows = out.at("/data/vehicles/rows");
    assertThat(rows).extracting(r -> r.get("id").asText()).containsExactly("v1", "v2", "v3");
    assertThat(rows.get(0).get("costPerMile").asDouble()).isEqualTo(0.62);
    assertThat(rows.get(0).at("/driver/licenseNumber").asText()).isEqualTo("TX-48210937");
  }

  @Test
  void aDriverSeesOwnVehicleOnlyAndNoCostOrLicense() throws Exception {
    JsonNode out = ask("lee", "northside", DRIVER, "{ vehicles(first: 10) { rows { id costPerMile driver { id } } } }");
    assertThat(out.has("errors")).as(out.toString()).isFalse();
    JsonNode rows = out.at("/data/vehicles/rows");
    assertThat(rows).extracting(r -> r.get("id").asText()).containsExactly("v1");
    assertThat(rows.get(0).get("costPerMile").isNull()).isTrue();
    assertThat(rows.get(0).get("driver").isNull()).isTrue();
    assertThat(ask("lee", "northside", DRIVER, "{ vehicle(id: \"v2\") { id } }").at("/data/vehicle").isNull()).isTrue();
  }

  @Test
  void refusesWithACodeWhenThePermissionIsMissing() throws Exception {
    JsonNode out = ask("nobody", "northside", new String[0], "{ vehicles(first: 5) { rows { id } } }");
    assertThat(out.at("/errors/0/extensions/code").asText()).isEqualTo("FORBIDDEN");
  }

  @Test
  void aBusinessCannotAskForAnotherBusinessesVehicle() throws Exception {
    assertThat(ask("priya", "harbor", MANAGER, "{ vehicle(id: \"v1\") { id } }").at("/data/vehicle").isNull()).isTrue();
  }

  @Test
  void addsAVehicleAndReturnsProblemsForABadVin() throws Exception {
    JsonNode out = ask("dana", "northside", MANAGER, "mutation { addVehicle(input: { vin: \"BAD\" }) { vehicle { id } problems { field message } } }");
    assertThat(out.at("/data/addVehicle/vehicle").isNull()).isTrue();
    assertThat(out.at("/data/addVehicle/problems/0/field").asText()).isEqualTo("vin");
  }

  @Test
  void answersTheFederationQuestions() throws Exception {
    JsonNode service = ask("dana", "northside", MANAGER, "{ _service { sdl } }");
    assertThat(service.at("/data/_service/sdl").asText()).contains("type Vehicle @key");
    JsonNode out = ask("dana", "northside", MANAGER,
        "query($r: [_Any!]!) { _entities(representations: $r) { ... on Vehicle { id name } ... on Driver { id name } } }",
        Map.of("r", List.of(Map.of("__typename", "Vehicle", "id", "v2"), Map.of("__typename", "Driver", "id", "d4"), Map.of("__typename", "Vehicle", "id", "nope"))));
    assertThat(out.has("errors")).as(out.toString()).isFalse();
    assertThat(out.at("/data/_entities/0/name").asText()).isEqualTo("2017 Tesla Model S");
    assertThat(out.at("/data/_entities/1/name").asText()).isEqualTo("Sam Ortiz");
    assertThat(out.at("/data/_entities/2").isNull()).isTrue();
  }

  @Test
  void refusesARequestWithoutAToken() throws Exception {
    mvc.perform(post("/graphql").contentType(MediaType.APPLICATION_JSON).content("{\"query\":\"{ __typename }\"}"))
        .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isUnauthorized());
  }

  @Test
  void answersItsHealthCheckWithoutAToken() throws Exception {
    mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/health"))
        .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isOk());
  }
}
