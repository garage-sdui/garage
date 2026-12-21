package dev.garage.vehicles;

import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class HealthController {
  @GetMapping("/health")
  Map<String, Object> health() {
    return Map.of("ok", true, "service", "vehicles");
  }
}
