# ── Stage 1: build the Revolve theme jar with Keycloakify ────────────────────
# `keycloakify build` packages the theme with Maven, so the image needs both
# Node and Maven (which pulls in a JDK).
FROM node:22-bookworm AS theme-builder
RUN apt-get update \
  && apt-get install -y --no-install-recommends maven \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /theme
COPY keycloak-theme/package*.json ./
# The postinstall script (keycloakify sync-extensions) needs the sources, so it runs after COPY
RUN npm ci --ignore-scripts
COPY keycloak-theme/ ./
RUN npx keycloakify sync-extensions && npm run build && npx keycloakify build

# ── Stage 2: build the sorted-users admin endpoint (runs the unit tests) ─────
FROM maven:3.9-eclipse-temurin-21 AS extension-builder
WORKDIR /extension
COPY keycloak-extension/pom.xml ./
RUN mvn -B -q dependency:go-offline
COPY keycloak-extension/src ./src
RUN mvn -B -q package

# ── Stage 3: optimised Keycloak build with the theme and extension providers ─
FROM quay.io/keycloak/keycloak:26.5.6 AS keycloak-builder

ENV KC_DB=postgres \
  KC_HEALTH_ENABLED=true \ 
  KC_HTTP_MANAGEMENT_HEALTH_ENABLED=false \
  KC_TRACING_ENABLED=true \ 
  KC_HTTP_ENABLED=true
COPY --from=theme-builder /theme/dist_keycloak/keycloak-theme.jar /opt/keycloak/providers/keycloak-theme.jar
COPY --from=extension-builder /extension/target/keycloak-extension.jar /opt/keycloak/providers/keycloak-extension.jar
RUN /opt/keycloak/bin/kc.sh build

# -------
FROM quay.io/keycloak/keycloak:26.5.6
COPY --from=keycloak-builder /opt/keycloak/ /opt/keycloak/

USER keycloak

ENTRYPOINT ["/opt/keycloak/bin/kc.sh", "start", "--optimized"]
