package demo.keycloak.sortedusers;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;

import org.jboss.resteasy.reactive.NoCache;
import org.keycloak.models.Constants;
import org.keycloak.representations.idm.UserRepresentation;
import org.keycloak.services.ErrorResponse;
import org.keycloak.services.resources.admin.UsersResource;

/**
 * {@code /admin/realms/{realm}/users-sorted}: the built-in user list plus a {@code sort} parameter.
 *
 * <p>Filtering, permission checks and the shape of each user come from Keycloak's own
 * {@link UsersResource}; this class only sorts and pages the result.
 */
public class SortedUsersResource {

    private static final String SEARCH_ID_PREFIX = "id:";

    private final UsersResource users;
    private final int maxSortWindow;
    private final Locale collationLocale;

    /**
     * @param collationLocale language whose alphabet orders text values (realm default locale)
     */
    public SortedUsersResource(UsersResource users, int maxSortWindow, Locale collationLocale) {
        this.users = users;
        this.maxSortWindow = maxSortWindow;
        this.collationLocale = collationLocale;
    }

    /**
     * Same parameters and defaults as {@code GET /admin/realms/{realm}/users}, plus {@code sort}.
     * Without {@code sort} the call is passed straight through.
     */
    @GET
    @NoCache
    @Produces(MediaType.APPLICATION_JSON)
    public List<UserRepresentation> getUsers(
            @QueryParam("search") String search,
            @QueryParam("lastName") String lastName,
            @QueryParam("firstName") String firstName,
            @QueryParam("email") String email,
            @QueryParam("username") String username,
            @QueryParam("emailVerified") Boolean emailVerified,
            @QueryParam("idpAlias") String idpAlias,
            @QueryParam("idpUserId") String idpUserId,
            @QueryParam("first") Integer first,
            @QueryParam("max") Integer max,
            @QueryParam("enabled") Boolean enabled,
            @QueryParam("briefRepresentation") Boolean briefRepresentation,
            @QueryParam("exact") Boolean exact,
            @QueryParam("q") String q,
            @QueryParam("sort") List<String> sort) {

        UserSort userSort = parseSort(sort);

        if (userSort.isEmpty()) {
            try (Stream<UserRepresentation> page = users.getUsers(search, lastName, firstName, email, username,
                    emailVerified, idpAlias, idpUserId, first, max, enabled, briefRepresentation, exact, q)) {
                return page.toList();
            }
        }

        boolean wantBrief = Boolean.TRUE.equals(briefRepresentation);
        // Sort over brief representations unless a key needs custom attributes (full only)
        boolean sortOnBrief = !userSort.needsFullRepresentation();

        // 1. Every match, capped at window + 1 so an oversized result can be detected
        List<UserRepresentation> matches;
        try (Stream<UserRepresentation> all = users.getUsers(search, lastName, firstName, email, username,
                emailVerified, idpAlias, idpUserId, 0, maxSortWindow + 1, enabled, sortOnBrief, exact, q)) {
            matches = all.toList();
        }
        if (matches.size() > maxSortWindow) {
            throw ErrorResponse.error("More than " + maxSortWindow
                    + " users match. Narrow the filters to sort the result.", Response.Status.BAD_REQUEST);
        }

        // 2. Sort and page with Keycloak's defaults: offset 0, max 100, negative max = unlimited
        long offset = first == null || first < 0 ? 0 : first;
        int limit = max == null ? Constants.DEFAULT_MAX_RESULTS : max;
        List<UserRepresentation> page = matches.stream()
                .sorted(userSort.comparator(collationLocale))
                .skip(offset)
                .limit(limit < 0 ? Long.MAX_VALUE : limit)
                .toList();

        // 3. The page is in the wrong shape when sorting used a different representation
        if (page.isEmpty() || sortOnBrief == wantBrief) {
            return page;
        }
        return refetch(page, wantBrief);
    }

    /** Re-reads the page through Keycloak's {@code search=id:...} path and keeps the sorted order. */
    private List<UserRepresentation> refetch(List<UserRepresentation> page, boolean brief) {
        String idSearch = SEARCH_ID_PREFIX + page.stream()
                .map(UserRepresentation::getId)
                .collect(Collectors.joining(" "));

        Map<String, UserRepresentation> byId;
        try (Stream<UserRepresentation> reps = users.getUsers(idSearch, null, null, null, null, null, null, null,
                null, page.size(), null, brief, null, null)) {
            byId = reps.collect(Collectors.toMap(UserRepresentation::getId, Function.identity(), (a, b) -> a));
        }

        // A user deleted between the two reads is simply dropped from the page
        return page.stream()
                .map(user -> byId.get(user.getId()))
                .filter(Objects::nonNull)
                .toList();
    }

    /** Same parameters and result as {@code GET /admin/realms/{realm}/users/count}. */
    @GET
    @Path("count")
    @NoCache
    @Produces(MediaType.APPLICATION_JSON)
    public Integer getUsersCount(
            @QueryParam("search") String search,
            @QueryParam("lastName") String lastName,
            @QueryParam("firstName") String firstName,
            @QueryParam("email") String email,
            @QueryParam("username") String username,
            @QueryParam("emailVerified") Boolean emailVerified,
            @QueryParam("idpAlias") String idpAlias,
            @QueryParam("idpUserId") String idpUserId,
            @QueryParam("enabled") Boolean enabled,
            @QueryParam("exact") Boolean exact,
            @QueryParam("q") String q) {
        return users.getUsersCount(search, lastName, firstName, email, username,
                emailVerified, idpAlias, idpUserId, enabled, exact, q);
    }

    private static UserSort parseSort(List<String> sort) {
        try {
            return UserSort.parse(sort);
        } catch (IllegalArgumentException e) {
            throw ErrorResponse.error(e.getMessage(), Response.Status.BAD_REQUEST);
        }
    }
}
