package dev.garage.__name__;

/** One item of one business: `__Name__Item` in the graph, where every team's names are its own. Replace it with what this team owns. */
public record Item(String id, String tenant, String name) {}
