package dev.garage.__name__;

import java.util.List;
import java.util.Optional;
import org.springframework.stereotype.Component;

/** Made-up data, apart by business. Replace it with your database (see how the vehicles repo uses DynamoDB). */
@Component
public class MemoryItemStore implements ItemStore {
  private final List<Item> all = List.of(new Item("1", "northside", "First item"), new Item("2", "northside", "Second item"), new Item("3", "harbor", "Harbor item"));

  @Override
  public List<Item> items(String tenant) {
    return all.stream().filter(i -> i.tenant().equals(tenant)).toList();
  }

  @Override
  public Optional<Item> item(String tenant, String id) {
    return items(tenant).stream().filter(i -> i.id().equals(id)).findFirst();
  }
}
