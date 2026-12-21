package dev.garage.__name__;

import java.util.List;
import java.util.Optional;
import org.springframework.stereotype.Service;

/** The business rules. Nothing here knows about GraphQL or about which database holds the data. */
@Service
public class ItemService {
  private final ItemStore store;

  public ItemService(ItemStore store) {
    this.store = store;
  }

  public Page<Item> items(String tenant, int first, String after) {
    List<Item> all = store.items(tenant);
    int from = Math.min(offset(after), all.size());
    int to = Math.min(from + Math.max(1, Math.min(first, 50)), all.size());
    return new Page<>(all.subList(from, to), to < all.size() ? String.valueOf(to) : null);
  }

  public Optional<Item> item(String tenant, String id) {
    return store.item(tenant, id);
  }

  static int offset(String after) {
    try {
      return after == null || after.isBlank() ? 0 : Math.max(0, Integer.parseInt(after));
    } catch (NumberFormatException e) {
      return 0;
    }
  }
}
