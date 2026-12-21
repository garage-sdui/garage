# Connect an API

Your backend talks to outside services. Nothing else does.

1. **Pick the API.** The examples use two free ones with no key, both from the US road safety agency (NHTSA): a VIN decoder and recalls.
2. **Call it only from your service**, with a time limit of a few seconds, and keep answers for a while.
3. **Map the answer** into your own names, and check its shape: an outside answer can change.
4. **Plan for it being down.** Both services keep a recorded real answer and use it when the service cannot be reached. `NHTSA_OFFLINE=1` forces it.
5. **Expose it in your subgraph** as a field a screen can ask for. A field that may fail is nullable, so the rest of the page still comes back.
6. **Use it in a screen** and release. No app release.

Test with recorded answers, never the live service.

The vehicles team does this inside its Spring Boot subgraph ([spring-subgraph.md](spring-subgraph.md)); the upkeep team does it in a Node service behind its Node subgraph.
