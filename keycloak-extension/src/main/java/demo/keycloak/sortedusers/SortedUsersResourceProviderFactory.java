package demo.keycloak.sortedusers;

import java.util.List;

import org.keycloak.Config;
import org.keycloak.models.KeycloakSession;
import org.keycloak.models.KeycloakSessionFactory;
import org.keycloak.provider.ProviderConfigProperty;
import org.keycloak.provider.ProviderConfigurationBuilder;
import org.keycloak.services.resources.admin.ext.AdminRealmResourceProvider;
import org.keycloak.services.resources.admin.ext.AdminRealmResourceProviderFactory;

/**
 * Registers the {@code users-sorted} admin endpoint.
 *
 * <p>Config: {@code KC_SPI_ADMIN_REALM_RESTAPI_EXTENSION__USERS_SORTED__MAX_SORT_WINDOW}
 * (or {@code --spi-admin-realm-restapi-extension--users-sorted--max-sort-window}).
 */
public class SortedUsersResourceProviderFactory implements AdminRealmResourceProviderFactory {

    /** Also the URL path segment: {@code /admin/realms/{realm}/users-sorted}. */
    public static final String ID = "users-sorted";

    static final String MAX_SORT_WINDOW = "maxSortWindow";
    static final int DEFAULT_MAX_SORT_WINDOW = 10_000;
    static final int UPPER_MAX_SORT_WINDOW = 1_000_000;

    private int maxSortWindow = DEFAULT_MAX_SORT_WINDOW;

    @Override
    public AdminRealmResourceProvider create(KeycloakSession session) {
        return new SortedUsersResourceProvider(maxSortWindow);
    }

    @Override
    public void init(Config.Scope config) {
        int configured = config.getInt(MAX_SORT_WINDOW, DEFAULT_MAX_SORT_WINDOW);
        if (configured < 1 || configured > UPPER_MAX_SORT_WINDOW) {
            throw new IllegalArgumentException(MAX_SORT_WINDOW + " must be between 1 and "
                    + UPPER_MAX_SORT_WINDOW + ", got " + configured);
        }
        maxSortWindow = configured;
    }

    @Override
    public void postInit(KeycloakSessionFactory factory) {
    }

    @Override
    public void close() {
    }

    @Override
    public String getId() {
        return ID;
    }

    @Override
    public List<ProviderConfigProperty> getConfigMetadata() {
        return ProviderConfigurationBuilder.create()
                .property()
                .name(MAX_SORT_WINDOW)
                .type(ProviderConfigProperty.INTEGER_TYPE)
                .helpText("Most users a sorted request may match. Sorting happens in memory, so larger "
                        + "results are rejected with 400 and the caller must narrow the filters.")
                .defaultValue(DEFAULT_MAX_SORT_WINDOW)
                .add()
                .build();
    }
}
