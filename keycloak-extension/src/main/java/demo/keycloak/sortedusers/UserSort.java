package demo.keycloak.sortedusers;

import java.text.Collator;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;

import org.keycloak.representations.idm.UserRepresentation;

/**
 * Parses the {@code sort} query parameter and turns it into a comparator over
 * {@link UserRepresentation}s.
 *
 * <p>Syntax: comma-separated keys, a leading {@code -} means descending, and the
 * parameter may be repeated. Example: {@code sort=lastName,-createdTimestamp}.
 *
 * <p>Rules:
 * <ul>
 *   <li>Strings use a {@link Collator} for the given locale at secondary strength: case-insensitive,
 *       with language-specific letters ordered as that language expects (with {@code pl},
 *       {@code Ł} follows {@code L}; with {@link Locale#ROOT} it sorts after {@code Z}).</li>
 *   <li>Missing values sort last in both directions.</li>
 *   <li>{@code username} then {@code id} are appended as tiebreakers, so paging is stable.</li>
 * </ul>
 */
public final class UserSort {

    static final String ATTRIBUTE_PREFIX = "attributes.";

    static final Set<String> BUILT_IN_FIELDS = Set.of(
            "username", "email", "firstName", "lastName", "createdTimestamp", "enabled", "emailVerified");

    /** One sort key: a field (or {@code attributes.<name>}) and its direction. */
    public record Key(String field, boolean descending) {

        boolean isAttribute() {
            return field.startsWith(ATTRIBUTE_PREFIX);
        }
    }

    private final List<Key> keys;

    private UserSort(List<Key> keys) {
        this.keys = List.copyOf(keys);
    }

    /**
     * @param sortParams raw values of every {@code sort} query parameter; may be {@code null}
     * @throws IllegalArgumentException with a client-facing message when a key is invalid
     */
    public static UserSort parse(List<String> sortParams) {
        List<Key> keys = new ArrayList<>();
        if (sortParams != null) {
            for (String param : sortParams) {
                if (param == null) {
                    continue;
                }
                for (String token : param.split(",")) {
                    String trimmed = token.trim();
                    if (trimmed.isEmpty()) {
                        continue;
                    }
                    keys.add(parseKey(trimmed));
                }
            }
        }
        return new UserSort(keys);
    }

    private static Key parseKey(String token) {
        boolean descending = token.startsWith("-");
        // "+" is accepted for symmetry; in a raw query string it arrives as a space and is trimmed away
        String field = (descending || token.startsWith("+")) ? token.substring(1).trim() : token;

        if (BUILT_IN_FIELDS.contains(field)) {
            return new Key(field, descending);
        }
        if (field.startsWith(ATTRIBUTE_PREFIX) && field.length() > ATTRIBUTE_PREFIX.length()) {
            return new Key(field, descending);
        }
        throw new IllegalArgumentException("Unsupported sort key '" + token + "'. Use one of "
                + String.join(", ", BUILT_IN_FIELDS.stream().sorted().toList())
                + " or attributes.<name>, optionally prefixed with '-' for descending order.");
    }

    public List<Key> keys() {
        return keys;
    }

    public boolean isEmpty() {
        return keys.isEmpty();
    }

    /** Custom attributes are only present on full representations. */
    public boolean needsFullRepresentation() {
        return keys.stream().anyMatch(Key::isAttribute);
    }

    /**
     * Builds a fresh comparator; {@link Collator} instances are not shared between requests.
     *
     * @param locale language whose alphabet orders text values
     */
    public Comparator<UserRepresentation> comparator(Locale locale) {
        Collator collator = Collator.getInstance(locale);
        collator.setStrength(Collator.SECONDARY);
        Comparator<String> text = collator::compare;

        Comparator<UserRepresentation> result = (a, b) -> 0;
        for (Key key : keys) {
            result = result.thenComparing(keyComparator(key, text));
        }
        // Stable order across pages: username is unique within a realm, id covers anything else
        return result
                .thenComparing(UserRepresentation::getUsername, nullsLast(text, false))
                .thenComparing(UserRepresentation::getId, nullsLast(Comparator.<String>naturalOrder(), false));
    }

    private static Comparator<UserRepresentation> keyComparator(Key key, Comparator<String> text) {
        return switch (key.field()) {
            case "username" -> by(UserRepresentation::getUsername, text, key);
            case "email" -> by(UserRepresentation::getEmail, text, key);
            case "firstName" -> by(UserRepresentation::getFirstName, text, key);
            case "lastName" -> by(UserRepresentation::getLastName, text, key);
            case "createdTimestamp" -> by(UserRepresentation::getCreatedTimestamp, Comparator.naturalOrder(), key);
            case "enabled" -> by(UserRepresentation::isEnabled, Comparator.naturalOrder(), key);
            case "emailVerified" -> by(UserRepresentation::isEmailVerified, Comparator.naturalOrder(), key);
            default -> by(user -> firstAttributeValue(user, key.field().substring(ATTRIBUTE_PREFIX.length())), text, key);
        };
    }

    private static <T> Comparator<UserRepresentation> by(
            Function<UserRepresentation, T> extractor, Comparator<T> order, Key key) {
        return Comparator.comparing(extractor, nullsLast(order, key.descending()));
    }

    /** Missing values go last regardless of direction; only present values are reversed. */
    private static <T> Comparator<T> nullsLast(Comparator<T> order, boolean descending) {
        Comparator<T> directed = descending ? order.reversed() : order;
        return Comparator.nullsLast(directed);
    }

    private static String firstAttributeValue(UserRepresentation user, String name) {
        Map<String, List<String>> attributes = user.getAttributes();
        if (attributes == null) {
            return null;
        }
        List<String> values = attributes.get(name);
        if (values == null || values.isEmpty()) {
            return null;
        }
        String value = values.get(0);
        return value == null || value.isEmpty() ? null : value;
    }
}
