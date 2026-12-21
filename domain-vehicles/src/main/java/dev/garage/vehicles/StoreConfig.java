package dev.garage.vehicles;

import java.net.URI;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.dynamodb.DynamoDbClientBuilder;

@Configuration
public class StoreConfig {

  /** The team's own DynamoDB. With an endpoint it is DynamoDB Local; without one it is the real service. */
  @Bean
  @Profile("!memory")
  Store dynamoStore(@Value("${garage.dynamo.table}") String table, @Value("${garage.dynamo.endpoint:}") String endpoint, @Value("${garage.dynamo.region}") String region) {
    DynamoDbClientBuilder client = DynamoDbClient.builder().region(Region.of(region)).httpClient(UrlConnectionHttpClient.create());
    if (!endpoint.isBlank()) client.endpointOverride(URI.create(endpoint)).credentialsProvider(StaticCredentialsProvider.create(AwsBasicCredentials.create("local", "local")));
    Store store = new DynamoStore(client.build(), table);
    store.migrate();
    return store;
  }

  @Bean
  @Profile("memory")
  Store memoryStore() {
    Store store = new MemoryStore();
    store.migrate();
    return store;
  }
}
