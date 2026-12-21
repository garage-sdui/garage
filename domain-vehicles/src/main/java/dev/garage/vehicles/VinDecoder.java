package dev.garage.vehicles;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Decodes a VIN with NHTSA's free vPIC service, and keeps the answer for a day. When the service cannot be
 * reached (a VPN, no network), or tests ask for it, a recorded real answer is used, and says so.
 */
@Component
public class VinDecoder {
  static final Pattern VIN = Pattern.compile("^[A-HJ-NPR-Z0-9]{17}$");
  private static final long DAY_MS = 24L * 60 * 60 * 1000;
  private static final int MAX_CACHED = 500;

  private record Entry(long at, Optional<Decoded> value) {}

  private final ObjectMapper json = new ObjectMapper();
  private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
  private final Map<String, Entry> cache = new ConcurrentHashMap<>();
  private final JsonNode recorded;
  private final boolean offline;

  public VinDecoder(@Value("${garage.nhtsa-offline:false}") boolean offline) throws IOException {
    this.offline = offline;
    try (InputStream in = getClass().getResourceAsStream("/vin-decodes.json")) {
      this.recorded = json.readTree(in);
    }
  }

  static String title(String text) {
    StringBuilder out = new StringBuilder();
    boolean start = true;
    for (char c : text.toLowerCase(Locale.ROOT).toCharArray()) {
      out.append(start && Character.isLetterOrDigit(c) ? Character.toUpperCase(c) : c);
      start = !Character.isLetterOrDigit(c);
    }
    return out.toString();
  }

  /** Only a well-formed VIN is looked up: anything else would be an outside call, and a cache entry, for nothing. */
  public Optional<Decoded> decode(String vin) {
    if (vin == null || !VIN.matcher(vin).matches()) return Optional.empty();
    Entry hit = cache.get(vin);
    if (hit != null && System.currentTimeMillis() - hit.at < DAY_MS) return hit.value;
    Optional<Decoded> value = offline ? Optional.empty() : fromNhtsa(vin);
    if (value.isEmpty()) value = fromRecording(vin);
    if (cache.size() >= MAX_CACHED) {
      Iterator<String> oldest = cache.keySet().iterator();
      if (oldest.hasNext()) cache.remove(oldest.next());
    }
    cache.put(vin, new Entry(System.currentTimeMillis(), value));
    return value;
  }

  private Optional<Decoded> fromNhtsa(String vin) {
    try {
      HttpRequest request = HttpRequest.newBuilder(URI.create("https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/" + URLEncoder.encode(vin, StandardCharsets.UTF_8) + "?format=json"))
          .timeout(Duration.ofMillis(3500)).GET().build();
      HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
      if (response.statusCode() != 200) return Optional.empty();
      JsonNode row = json.readTree(response.body()).path("Results").path(0);
      String make = row.path("Make").asText("");
      if (make.isEmpty()) return Optional.empty();
      return Optional.of(new Decoded(title(make), row.path("Model").asText(""), row.path("ModelYear").asInt(0), blank(row, "BodyClass"), blank(row, "FuelTypePrimary"), blank(row, "EngineCylinders"), blank(row, "Doors"), blank(row, "DriveType"), false));
    } catch (IOException | RuntimeException e) {
      return Optional.empty();
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      return Optional.empty();
    }
  }

  private static String blank(JsonNode row, String field) {
    String text = row.path(field).asText("");
    return text.isEmpty() ? null : text;
  }

  private Optional<Decoded> fromRecording(String vin) {
    JsonNode r = recorded.get(vin);
    if (r == null) return Optional.empty();
    return Optional.of(new Decoded(title(r.path("make").asText()), r.path("model").asText(), r.path("year").asInt(), text(r, "bodyClass"), text(r, "fuel"), text(r, "cylinders"), text(r, "doors"), text(r, "drive"), true));
  }

  private static String text(JsonNode node, String field) {
    return node.hasNonNull(field) ? node.get(field).asText() : null;
  }
}
