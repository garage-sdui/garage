FROM node:24-alpine
ARG NPM_REGISTRY=http://host.docker.internal:4873/
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY package.json package-lock.json ./
# The company npm registry (locally a container) holds the @garage packages. It is also the default registry,
# and the lock file's addresses are read against it.
RUN printf 'registry=%s\nreplace-registry-host=always\n' "$NPM_REGISTRY" > .npmrc \
  && npm ci --no-audit --no-fund
COPY . .
RUN npm run build
ENV NODE_ENV=production
USER node
EXPOSE 5200
CMD ["npx", "next", "start", "-p", "5200"]
