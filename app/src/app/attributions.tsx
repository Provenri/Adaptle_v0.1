import { Image } from 'expo-image';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OpenBookArchAppIcon } from '@/components/OpenBookArchAppIcon';
import { PageTransition } from '@/components/page-transition';
import { ThemedText } from '@/components/themed-text';
import { BottomTabInset, Depth, MaxContentWidth, Spacing } from '@/constants/theme';
import { useStandaloneBack } from '@/hooks/use-standalone-back';

const TMDB_URL = 'https://www.themoviedb.org/';
const ISBNDB_URL = 'https://isbndb.com/';
const GOOGLE_BOOKS_URL = 'https://books.google.com/';
const OPEN_LIBRARY_URL = 'https://openlibrary.org/';
const HARDCOVER_URL = 'https://hardcover.app/';

export default function AttributionsScreen() {
  return <AttributionsContent onBack={useStandaloneBack()} />;
}

export function AttributionsContent({ onBack }: { onBack: () => void }) {
  return (
    <PageTransition style={styles.root}>
      <SafeAreaView style={styles.safeArea}>
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          testID="attributions-page">
          <Pressable
            accessibilityLabel="Back to Profile"
            accessibilityRole="button"
            onPress={onBack}
            style={styles.backButton}>
            <ThemedText type="smallBold">← Back</ThemedText>
          </Pressable>

          <View style={styles.header}>
            <OpenBookArchAppIcon size={52} />
            <View style={styles.headerCopy}>
              <ThemedText type="subtitle">Attributions</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Data and artwork sources used by Adaptle.
              </ThemedText>
            </View>
          </View>

          <AttributionSection title="The Movie Database (TMDB)">
            <ExternalLink accessibilityLabel="Visit The Movie Database (TMDB)" url={TMDB_URL}>
              <Image
                accessibilityLabel="Official The Movie Database logo"
                contentFit="contain"
                source={require('../../assets/images/tmdb-logo.png')}
                style={styles.tmdbLogo}
              />
            </ExternalLink>
            <ThemedText type="small">
              Movie metadata, posters, and cast portraits may be supplied by The Movie Database.
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              This product uses the TMDB API but is not endorsed or certified by TMDB.
            </ThemedText>
          </AttributionSection>

          <AttributionSection title="ISBNdb">
            <ThemedText type="small">
              Selected book-cover source images and bibliographic data may be supplied by ISBNdb.
              Approved ISBNdb originals are optimized and served from Adaptle&apos;s Supabase
              Storage.
            </ThemedText>
            <ExternalLink accessibilityLabel="Visit ISBNdb" url={ISBNDB_URL}>
              <ThemedText style={styles.textLink} type="smallBold">
                Visit ISBNdb
              </ThemedText>
            </ExternalLink>
          </AttributionSection>

          <AttributionSection title="Google Books">
            <ExternalLink accessibilityLabel="Visit Google Books" url={GOOGLE_BOOKS_URL}>
              <Image
                accessibilityLabel="Powered by Google"
                contentFit="contain"
                source={require('../../assets/images/powered-by-google.png')}
                style={styles.googleBadge}
              />
            </ExternalLink>
            <ThemedText type="small">
              Selected book-cover images and bibliographic data may be supplied by Google Books.
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Book-cover publisher text identifies the selected cover edition when available.
            </ThemedText>
          </AttributionSection>

          <AttributionSection title="Open Library">
            <ThemedText type="small">
              Selected book-cover images may be supplied by Open Library, an Internet Archive
              project. Approved Open Library covers are optimized and served from Adaptle&apos;s
              Supabase Storage.
            </ThemedText>
            <ExternalLink accessibilityLabel="Visit Open Library" url={OPEN_LIBRARY_URL}>
              <ThemedText style={styles.textLink} type="smallBold">
                Visit Open Library
              </ThemedText>
            </ExternalLink>
          </AttributionSection>

          <AttributionSection title="Hardcover">
            <ThemedText type="small">
              Matching edition images and bibliographic data may be supplied by Hardcover.
              Approved covers are visually reviewed, optimized, attributed to their edition
              publisher, and served from Adaptle&apos;s Supabase Storage.
            </ThemedText>
            <ExternalLink accessibilityLabel="Visit Hardcover" url={HARDCOVER_URL}>
              <ThemedText style={styles.textLink} type="smallBold">
                Visit Hardcover
              </ThemedText>
            </ExternalLink>
          </AttributionSection>
        </ScrollView>
      </SafeAreaView>
    </PageTransition>
  );
}

function AttributionSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View accessibilityLabel={`${title} attribution`} style={styles.section}>
      <ThemedText type="smallBold" style={styles.sectionTitle}>
        {title}
      </ThemedText>
      {children}
    </View>
  );
}

function ExternalLink({
  accessibilityLabel,
  url,
  children,
}: {
  accessibilityLabel: string;
  url: string;
  children: React.ReactNode;
}) {
  return (
    <Pressable
      accessibilityHint="Opens an external website"
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="link"
      onPress={() => void Linking.openURL(url)}
      style={({ pressed }) => [styles.externalLink, pressed && styles.pressed]}>
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: 'center', flex: 1 },
  safeArea: { flex: 1, maxWidth: MaxContentWidth, width: '100%' },
  content: {
    gap: Spacing.three,
    padding: Spacing.four,
    paddingHorizontal: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.six,
  },
  backButton: {
    alignSelf: 'flex-start',
    minHeight: 44,
    justifyContent: 'center',
    paddingVertical: Spacing.two,
  },
  header: { alignItems: 'center', flexDirection: 'row', gap: Spacing.two },
  headerCopy: { flex: 1, minWidth: 0 },
  section: {
    ...Depth.surface,
    backgroundColor: '#FFFFFF',
    borderColor: '#D9DFDB',
    borderRadius: 14,
    borderWidth: 1,
    gap: Spacing.two,
    padding: Spacing.three,
  },
  sectionTitle: { color: '#173E32', fontSize: 17, lineHeight: 22 },
  externalLink: {
    alignSelf: 'flex-start',
    justifyContent: 'center',
    minHeight: 44,
    paddingVertical: Spacing.one,
  },
  tmdbLogo: { height: 30, width: 200 },
  googleBadge: { height: 30, width: 62 },
  textLink: { color: '#117579', textDecorationLine: 'underline' },
  pressed: { opacity: 0.72 },
});
