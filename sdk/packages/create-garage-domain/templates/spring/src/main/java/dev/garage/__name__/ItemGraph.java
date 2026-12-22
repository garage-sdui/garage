package dev.garage.__name__;

import org.springframework.graphql.data.method.annotation.Argument;
import org.springframework.graphql.data.method.annotation.QueryMapping;
import org.springframework.stereotype.Controller;

/** This team's part of the graph. Who may see what is decided here, and the business comes from the token. */
@Controller
public class ItemGraph {
  private final ItemService service;

  public ItemGraph(ItemService service) {
    this.service = service;
  }

  @QueryMapping("__name__Items")
  public Page<Item> items(@Argument int first, @Argument String after) {
    Who who = Who.current().require("__name__:read");
    return service.items(who.tenant(), first, after);
  }
}
