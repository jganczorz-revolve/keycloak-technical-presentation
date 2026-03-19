FROM quay.io/keycloak/keycloak:26.5.6 AS keycloak-builder

ENV KC_DB=postgres \
  KC_HEALTH_ENABLED=true \ 
  KC_HTTP_MANAGEMENT_HEALTH_ENABLED=false \
  KC_TRACING_ENABLED=true \ 
  KC_HTTP_ENABLED=true
RUN /opt/keycloak/bin/kc.sh build

# -------
FROM quay.io/keycloak/keycloak:26.5.6
COPY --from=keycloak-builder /opt/keycloak/ /opt/keycloak/

USER keycloak

ENTRYPOINT ["/opt/keycloak/bin/kc.sh", "start", "--optimized"]