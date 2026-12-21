package dev.garage.__name__;

import java.util.List;
import java.util.Optional;

/** Where this team's data lives. Every call is for one business (`tenant`): nobody reads another business's items. */
public interface ItemStore {
  List<Item> items(String tenant);

  Optional<Item> item(String tenant, String id);
}
