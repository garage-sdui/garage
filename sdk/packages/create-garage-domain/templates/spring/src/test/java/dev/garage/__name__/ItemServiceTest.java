package dev.garage.__name__;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class ItemServiceTest {
  final ItemService service = new ItemService(new MemoryItemStore());

  @Test
  void aBusinessSeesItsOwnItemsOnly() {
    assertThat(service.items("northside", 10, null).rows()).isNotEmpty().allMatch(i -> i.tenant().equals("northside"));
    assertThat(service.items("harbor", 10, null).rows()).allMatch(i -> i.tenant().equals("harbor"));
    assertThat(service.item("harbor", "1")).isEmpty();
  }

  @Test
  void listsInPages() {
    Page<Item> first = service.items("northside", 1, null);
    assertThat(first.rows()).hasSize(1);
    assertThat(first.next()).isEqualTo("1");
    assertThat(service.items("northside", 1, first.next()).next()).isNull();
  }
}
