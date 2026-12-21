# One image for the screens repo's Node services (the screen service and the Studio);
# the compose file in deploy/ runs it with a different command each time.
FROM node:24-alpine
ARG NPM_REGISTRY=http://host.docker.internal:4873/
# A network that inspects HTTPS (a company proxy): its root certificate comes in as a build secret.
ARG EXTRA_CA=none
RUN --mount=type=secret,id=extra_ca,required=false \
  if [ -s /run/secrets/extra_ca ]; then cat /run/secrets/extra_ca >> /etc/ssl/certs/ca-certificates.crt; fi
ENV NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /repo
RUN npm install -g --registry "$NPM_REGISTRY" pnpm@12.26.0
COPY . .
# The company npm registry (locally a container) holds the @garage packages.
RUN printf 'registry=%s\n@garage:registry=%s\n' "$NPM_REGISTRY" "$NPM_REGISTRY" > .npmrc \
  && pnpm install --frozen-lockfile \
  && pnpm -r run build
# The Studio opens a change as a pull request; on a computer with no GitHub it commits on a branch in a clone (STUDIO_REPOS_DIR).
RUN apk add --no-cache git && git config --system --add safe.directory '*'
ENV NODE_ENV=production
RUN mkdir -p /data && chown node:node /data
USER node
