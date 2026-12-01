package demo.keycloak.sortedusers;

import java.util.Locale;

import org.keycloak.models.KeycloakSession;
import org.keycloak.models.RealmModel;
import org.keycloak.services.resources.admin.AdminEventBuilder;
import org.keycloak.services.resources.admin.UsersResource;
import org.keycloak.services.resources.admin.ext.AdminRealmResourceProvider;
import org.keycloak.services.resources.admin.fgap.AdminPermissionEvaluator;

/**
 * Keycloak calls {@link #getResource} for {@code /admin/realms/{realm}/users-sorted} after it has
 * authenticated the admin token, so {@code auth} already knows who is calling.
 */
public class SortedUsersResourceProvider implements AdminRealmResourceProvider {

    private final int maxSortWindow;

    public SortedUsersResourceProvider(int maxSortWindow) {
        this.maxSortWindow = maxSortWindow;
    }

    @Override
    public Object getResource(KeycloakSession session, RealmModel realm,
                              AdminPermissionEvaluator auth, AdminEventBuilder adminEvent) {
        // UsersResource reads the realm from the session context, which RealmAdminResource has set
        return new SortedUsersResource(new UsersResource(session, auth, adminEvent), maxSortWindow,
                collationLocale(realm));
    }

    /** Text sorts in the realm's default language; without internationalization, language-neutral. */
    static Locale collationLocale(RealmModel realm) {
        String defaultLocale = realm.getDefaultLocale();
        if (!realm.isInternationalizationEnabled() || defaultLocale == null || defaultLocale.isBlank()) {
            return Locale.ROOT;
        }
        return Locale.forLanguageTag(defaultLocale);
    }

    @Override
    public void close() {
    }
}
