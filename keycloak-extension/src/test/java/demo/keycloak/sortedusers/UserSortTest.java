package demo.keycloak.sortedusers;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.keycloak.representations.idm.UserRepresentation;

class UserSortTest {

    private static UserRepresentation user(String username) {
        UserRepresentation user = new UserRepresentation();
        user.setId("id-" + username);
        user.setUsername(username);
        return user;
    }

    private static List<String> sorted(List<String> sortParams, UserRepresentation... users) {
        return sorted(Locale.ROOT, sortParams, users);
    }

    private static List<String> sorted(Locale locale, List<String> sortParams, UserRepresentation... users) {
        return Arrays.stream(users)
                .sorted(UserSort.parse(sortParams).comparator(locale))
                .map(UserRepresentation::getUsername)
                .toList();
    }

    @Test
    void parsesCommaSeparatedAndRepeatedKeys() {
        UserSort sort = UserSort.parse(List.of("lastName, -createdTimestamp", "attributes.department"));

        assertEquals(List.of(
                new UserSort.Key("lastName", false),
                new UserSort.Key("createdTimestamp", true),
                new UserSort.Key("attributes.department", false)), sort.keys());
        assertTrue(sort.needsFullRepresentation());
    }

    @Test
    void emptyOrMissingParamMeansNoSort() {
        assertTrue(UserSort.parse(null).isEmpty());
        assertTrue(UserSort.parse(List.of("", " , ")).isEmpty());
    }

    @Test
    void builtInKeysDoNotNeedFullRepresentation() {
        assertFalse(UserSort.parse(List.of("email,-enabled")).needsFullRepresentation());
    }

    @Test
    void plusPrefixMeansAscending() {
        assertEquals(List.of(new UserSort.Key("email", false)), UserSort.parse(List.of("+email")).keys());
    }

    @Test
    void rejectsUnknownKeys() {
        IllegalArgumentException error = assertThrows(IllegalArgumentException.class,
                () -> UserSort.parse(List.of("password")));
        assertTrue(error.getMessage().contains("'password'"));

        assertThrows(IllegalArgumentException.class, () -> UserSort.parse(List.of("attributes.")));
        assertThrows(IllegalArgumentException.class, () -> UserSort.parse(List.of("-")));
    }

    @Test
    void sortsDescending() {
        UserRepresentation older = user("older");
        older.setCreatedTimestamp(1_000L);
        UserRepresentation newer = user("newer");
        newer.setCreatedTimestamp(2_000L);

        assertEquals(List.of("newer", "older"), sorted(List.of("-createdTimestamp"), older, newer));
        assertEquals(List.of("older", "newer"), sorted(List.of("createdTimestamp"), newer, older));
    }

    @Test
    void missingValuesSortLastInBothDirections() {
        UserRepresentation withEmail = user("a");
        withEmail.setEmail("a@demo.com");
        UserRepresentation withoutEmail = user("b");

        assertEquals(List.of("a", "b"), sorted(List.of("email"), withoutEmail, withEmail));
        assertEquals(List.of("a", "b"), sorted(List.of("-email"), withoutEmail, withEmail));
    }

    @Test
    void textIsCaseInsensitive() {
        UserRepresentation upper = user("u1");
        upper.setFirstName("Bob");
        UserRepresentation lower = user("u2");
        lower.setFirstName("alice");
        UserRepresentation last = user("u3");
        last.setFirstName("carol");

        // A plain String compare would put every uppercase name before "alice"
        assertEquals(List.of("u2", "u1", "u3"), sorted(List.of("firstName"), last, upper, lower));
    }

    @Test
    void languageSpecificLettersFollowTheCollationLocale() {
        UserRepresentation lukasz = user("lukasz");
        lukasz.setFirstName("Łukasz");
        UserRepresentation lena = user("lena");
        lena.setFirstName("Lena");
        UserRepresentation zofia = user("zofia");
        zofia.setFirstName("Zofia");

        // Polish alphabet: L < Ł < ... < Z
        assertEquals(List.of("lena", "lukasz", "zofia"),
                sorted(Locale.forLanguageTag("pl"), List.of("firstName"), zofia, lukasz, lena));
        // Language-neutral rules do not know Ł, so it falls after Z
        assertEquals(List.of("lena", "zofia", "lukasz"),
                sorted(Locale.ROOT, List.of("firstName"), zofia, lukasz, lena));
    }

    @Test
    void secondKeyBreaksTiesOfTheFirst() {
        UserRepresentation smithNew = user("smith-new");
        smithNew.setLastName("Smith");
        smithNew.setCreatedTimestamp(2L);
        UserRepresentation smithOld = user("smith-old");
        smithOld.setLastName("Smith");
        smithOld.setCreatedTimestamp(1L);
        UserRepresentation brown = user("brown");
        brown.setLastName("Brown");
        brown.setCreatedTimestamp(3L);

        assertEquals(List.of("brown", "smith-new", "smith-old"),
                sorted(List.of("lastName,-createdTimestamp"), smithOld, brown, smithNew));
    }

    @Test
    void usernameIsTheImplicitTiebreaker() {
        UserRepresentation b = user("bob");
        b.setEnabled(true);
        UserRepresentation a = user("alice");
        a.setEnabled(true);

        assertEquals(List.of("alice", "bob"), sorted(List.of("enabled"), b, a));
    }

    @Test
    void sortsByFirstValueOfCustomAttribute() {
        UserRepresentation sales = user("s");
        sales.setAttributes(Map.of("department", List.of("Sales", "Marketing")));
        UserRepresentation hr = user("h");
        hr.setAttributes(Map.of("department", List.of("HR")));
        UserRepresentation none = user("n");

        assertEquals(List.of("s", "h", "n"), sorted(List.of("-attributes.department"), none, hr, sales));
    }

    @Test
    void booleansSortFalseFirstAscending() {
        UserRepresentation verified = user("v");
        verified.setEmailVerified(true);
        UserRepresentation unverified = user("u");
        unverified.setEmailVerified(false);

        assertEquals(List.of("u", "v"), sorted(List.of("emailVerified"), verified, unverified));
        assertEquals(List.of("v", "u"), sorted(List.of("-emailVerified"), unverified, verified));
    }
}
