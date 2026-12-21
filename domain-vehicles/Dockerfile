# Two images from one file:
#   --target runtime    the service, which is itself the subgraph (Java, Spring Boot)
#   --target publisher  the team's screens, module files and schema, with the garage command to publish them
# The team's components are not an image: their code is in the web and mobile apps, their contracts in the sdk.

FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /build
COPY pom.xml .
RUN mvn -B -q dependency:go-offline
COPY src src
COPY graph/schema.graphql graph/schema.graphql
# The tests run here, so an image is never made from code that fails them.
RUN mvn -B -q package

FROM eclipse-temurin:21-jre-alpine AS runtime
WORKDIR /app
RUN addgroup -S app && adduser -S app -G app
COPY --from=build /build/target/domain-vehicles-0.1.0.jar app.jar
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=65 -XX:+UseSerialGC -Xss512k"
USER app
EXPOSE 5500
ENTRYPOINT ["java", "-jar", "/app/app.jar"]

FROM node:24-alpine AS publisher
ARG NPM_REGISTRY=http://host.docker.internal:4873/
WORKDIR /app
COPY package.json package-lock.json ./
# The company npm registry (locally a container) holds the @garage packages. It is also the default registry,
# and the lock file's addresses are read against it.
RUN printf 'registry=%s\nreplace-registry-host=always\n' "$NPM_REGISTRY" > .npmrc \
  && npm ci --no-audit --no-fund
COPY garage.config.json module.vehicles.json module.drivers.json ./
COPY screens screens
COPY graph graph
USER node
