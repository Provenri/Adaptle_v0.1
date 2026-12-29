import { Link } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { PageTransition } from '@/components/page-transition';
import { ThemedView } from '@/components/themed-view';
import { OpenBookArchAppIcon } from '@/components/OpenBookArchAppIcon';
import { BottomTabInset, Depth, MaxContentWidth, Spacing } from '@/constants/theme';
import { getSupabaseClient, initializeAnonymousSession } from '@/lib/supabase';
import { LEGAL_CONFIG } from '@/lib/legal';
import { useStandaloneBack } from '@/hooks/use-standalone-back';

const CONTACT_EMAIL = LEGAL_CONFIG.contactEmail;
const EFFECTIVE_DATE = '29 December 2026';

export default function PrivacyPolicyScreen() {
  return <PrivacyPolicyContent onBack={useStandaloneBack()} />;
}

export function PrivacyPolicyContent({ onBack }: { onBack: () => void }) {
  const [anonymousId, setAnonymousId] = useState<string | null>(null);

  useEffect(() => {
    void getAnonymousId()
      .then(setAnonymousId)
      .catch(() => setAnonymousId(null));
  }, []);

  const requestDeletion = () => {
    const body = [
      'Please delete my Adaptle data.',
      anonymousId ? `Anonymous user ID: ${anonymousId}` : '',
      '',
      'I understand that deletion cannot be reversed.',
    ]
      .filter(Boolean)
      .join('\n');
    void Linking.openURL(
      `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Adaptle data deletion request')}&body=${encodeURIComponent(body)}`
    );
  };

  return (
    <PageTransition style={styles.root}>
      <SafeAreaView style={styles.safeArea}>
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          testID="privacy-policy">
          <Pressable accessibilityRole="button" onPress={onBack} style={styles.backButton}>
            <ThemedText type="smallBold">← Back</ThemedText>
          </Pressable>

          <View style={styles.brandRow}>
            <OpenBookArchAppIcon size={52} />
            <View>
              <ThemedText type="subtitle">Privacy Policy</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Adaptle · Effective {EFFECTIVE_DATE}
              </ThemedText>
            </View>
          </View>

          <PolicySection title="1. About Adaptle">
            <PolicyText>
              Adaptle is a daily book-to-screen trivia and reading-list app. This policy explains
              what information Adaptle processes, why it is processed, and how you can request
              access or deletion.
            </PolicyText>
            <PolicyText>
              Privacy contact: <Link href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</Link>
            </PolicyText>
          </PolicySection>

          <PolicySection title="2. Information we process">
            <PolicyText>
              <PolicyStrong>Anonymous account data.</PolicyStrong> Adaptle does not require a name,
              email address, password, or public profile for normal use. Supabase creates an
              anonymous user ID so your saved books, daily scores, and streak can be synchronized.
            </PolicyText>
            <PolicyText>
              <PolicyStrong>Your library and game data.</PolicyStrong> We store book ISBNs and
              factual catalog metadata such as publication year, book-to-movie comparison text, your
              book or movie recommendations, daily and practice puzzle results, points, round
              breakdown, and completion time. Library update records store the anonymous account ID,
              old and new ISBNs, operation ID, outcome, and time to safely retry or cancel updates;
              they are deleted with the account.
            </PolicyText>
            <PolicyText>
              <PolicyStrong>Catalogue search data.</PolicyStrong> Book title, author, and film title
              searches are sent to the Adaptle backend to find existing catalogue adaptations. These
              searches are not forwarded to external book-search or AI providers and are not used
              for advertising. The app does not use a barcode scanner or camera.
            </PolicyText>
            <PolicyText>
              <PolicyStrong>Technical data.</PolicyStrong> Backend and distribution services may
              process connection information such as IP address, request time, device/OS type,
              anonymous session identifier, and basic operational logs for security, delivery, and
              diagnostics. Adaptle does not include an advertising-ID or third-party crash-analytics
              SDK.
            </PolicyText>
            <PolicyText>
              <PolicyStrong>Anonymous app usage events.</PolicyStrong> Adaptle records limited
              first-party usage events to understand and improve the app, including viewed screens,
              puzzle starts and completions, saved or removed books, recommendation choices,
              catalogue searches, and Wall card, flip, comparison, and thread interactions. Events
              include the anonymous Supabase user ID, a temporary session ID, app version, platform,
              event time, and necessary non-sensitive identifiers such as a catalogue ISBN or puzzle
              mode. Event properties do not include guest aliases, search text, names, email addresses,
              or advertising identifiers.
            </PolicyText>
            <PolicyText>
              <PolicyStrong>Contact submissions.</PolicyStrong> If you use the contact form, Adaptle
              stores the category, subject, message, reply email, optional name, anonymous account
              ID, and submission time so the request can be answered or investigated. Do not include
              passwords, payment information, or other unrelated sensitive data.
            </PolicyText>
            <PolicyText>
              <PolicyStrong>Local storage.</PolicyStrong> Cached puzzles, your library,
              recommendations, scores, recent search responses, pending offline changes, the
              anonymous session, and your optional guest alias are stored locally. The native app
              uses MMKV; on the web, MMKV uses browser local storage where available. Cached content
              can be used across restarts and offline. The updated app removes old local Like or
              Dislike selections; devices that have not yet run it may still retain them. These
              selections are not synchronized to Supabase.
            </PolicyText>
            <PolicyText>
              <PolicyStrong>Sharing.</PolicyStrong> If you share a saved book-and-movie pair to the
              Wall, Adaptle publicly stores the catalogue ISBN, pair snapshot, your guest alias as
              it was written at that time, and the share time. One canonical pair card displays the
              aliases of all users who shared it.
              Recommendations are public as anonymous guest-alias entries grouped by Book, Movie,
              or Both; anonymous user IDs are not shown. Clearing a recommendation removes that
              entry. Before Adaptle publishes that pair, the card uses a frozen reviewed Comparison
              and Common Thread snapshot; after publication, the
              canonical card shows Adaptle&apos;s published cycle instead. The anonymous user ID is
              retained internally to enforce one share per pair and is not shown on the card. If you
              choose to share a practice challenge, its link includes the book&apos;s ISBN and may
              include its title, author, and TMDB ID. Sharing a daily score can include the date,
              score, round results, streak, and number of books saved. Recipients and the services
              you use to share can see the shared content.
            </PolicyText>
          </PolicySection>

          <PolicySection title="3. How information is used">
            <PolicyText>
              We use information only to provide and secure the app: authenticate anonymous
              sessions, load daily puzzles, save and synchronize your shelf, recommendations, and
              scores, calculate streaks, search catalogue adaptations, retrieve factual movie
              information and artwork, maintain service reliability, and respond to support or
              privacy requests. If you choose to share a Library pair, we use your guest alias to
              attribute its public Wall card.
            </PolicyText>
            <PolicyText>
              Popular on Adaptle uses counts of distinct users who saved a book to their libraries.
              A reader count is shown only when at least five users saved that book in the selected
              period. The ranking does not display individual users or their libraries.
            </PolicyText>
            <PolicyText>
              Anonymous app usage events are used only for product measurement and reliability,
              such as understanding active use, puzzle completion rates, library engagement, and
              which Wall features are used. They are not sold or used for behavioral advertising,
              and individual activity is not publicly displayed.
            </PolicyText>
            <PolicyText>
              Adaptle does not sell personal information and does not use your data for behavioral
              advertising.
            </PolicyText>
          </PolicySection>

          <PolicySection title="4. Service providers and third parties">
            <PolicyText>
              <PolicyStrong>Supabase</PolicyStrong> provides the database, anonymous authentication,
              and Edge Functions. See{' '}
              <Link href="https://supabase.com/privacy">supabase.com/privacy</Link>.
            </PolicyText>
            <PolicyText>
              <PolicyStrong>The Movie Database (TMDB)</PolicyStrong> receives book titles to search
              for possible adaptations and movie IDs to retrieve factual movie information. Loading
              TMDB poster and cast portrait images also contact TMDB image-delivery services, which
              receive connection information such as your IP address. This product uses the TMDB API
              but is not endorsed or certified by TMDB. See{' '}
              <Link href="https://www.themoviedb.org/privacy-policy">
                themoviedb.org/privacy-policy
              </Link>
              .
            </PolicyText>
            <PolicyText>
              <PolicyStrong>Wikidata</PolicyStrong> receives book titles, author names, and, when
              verifying a selected adaptation, its TMDB ID from the Adaptle backend to identify
              book-to-film relationships. Its service receives backend connection information. See{' '}
              <Link href="https://foundation.wikimedia.org/wiki/Policy:Privacy_policy">
                Wikimedia privacy policy
              </Link>
              .
            </PolicyText>
            <PolicyText>
              <PolicyStrong>ISBNdb, Google Books, Open Library, and Hardcover</PolicyStrong> provide
              book-cover source images and edition information for catalogue ISBNs. These providers
              are contacted by Adaptle&apos;s offline backend, not by the app during card taps.
              Offline cover preparation sends only catalogue identity and edition metadata, such as
              ISBN, title, author, and provider identifiers. Approved ISBNdb, Open Library, and
              Hardcover originals are optimized and served from Adaptle&apos;s Supabase Storage;
              Google Books may remain the direct image source when no approved stored copy exists.
              Loading those direct fallback images may expose standard connection information such
              as your IP address to Google.
            </PolicyText>
            <PolicyText>
              <PolicyStrong>Anthropic</PolicyStrong> and, as a fallback,{' '}
              <PolicyStrong>OpenAI</PolicyStrong> process limited catalogue metadata and
              Adaptle&apos;s prompts during separate offline catalogue preparation, not in response
              to your searches or card taps. Puzzle preparation sends book identity and generated
              hints. Book-versus-movie comparison preparation additionally sends book descriptions
              from Google Books, Open Library, or ISBNdb and TMDB synopsis text so the result can be
              checked against source material; raw source prose is not displayed or stored in
              Adaptle. No poster data, user search, anonymous account ID, or personal Library data
              is sent to these AI providers. Generated content is validated and editorially reviewed
              before being stored. See{' '}
              <Link href="https://www.anthropic.com/privacy">Anthropic privacy</Link> and{' '}
              <Link href="https://openai.com/privacy">OpenAI privacy</Link>.
            </PolicyText>
            <PolicyText>
              <PolicyStrong>Expo and Google Play</PolicyStrong> provide app builds, distribution,
              updates, and platform delivery. Their systems may process required installation,
              connection, and account information. See{' '}
              <Link href="https://expo.dev/privacy">expo.dev/privacy</Link> and{' '}
              <Link href="https://policies.google.com/privacy">policies.google.com/privacy</Link>.
            </PolicyText>
            <PolicyText>
              If configured, a transactional email provider sends contact-notification messages to
              the Adaptle support mailbox. Your reply email is used only to respond to your request.
            </PolicyText>
          </PolicySection>

          <PolicySection title="5. Storage, security, and retention">
            <PolicyText>
              Data sent between the app and Adaptle&apos;s providers uses HTTPS/TLS. Access to
              personal library and score rows is protected by Supabase row-level security tied to
              the anonymous user.
            </PolicyText>
            <PolicyText>
              Removing a book from your library deletes its personal shelf row and recommendation,
              while the copyright-safe catalog facts remain available to other users. Server-side
              score data and any remaining library data is retained until you request deletion or
              the service must retain a limited record for legal, security, or operational reasons.
              The retired live premise/puzzle preparation job records are removed as part of the
              catalogue-only backend migration. Local cached data remains until you clear the
              app&apos;s or browser&apos;s storage or uninstall the app, except for old reactions
              removed by the updated app.
            </PolicyText>
            <PolicyText>
              Raw anonymous usage events are retained for up to 180 days. Monthly aggregated
              product measurements may be retained separately for up to 24 months and do not
              identify individual users. The local analytics session and event queue remain on the
              device until it is reset, up to the queue limit, or synchronized and removed.
            </PolicyText>
          </PolicySection>

          <PolicySection title="6. Your rights and data deletion">
            <PolicyText>
              Depending on applicable law, including GDPR, you may ask to access, correct, restrict,
              or erase personal data, receive a copy of eligible data, object to processing, or
              lodge a complaint with your local data-protection authority.
            </PolicyText>
            <PolicyText>
              To request deletion or another privacy action, contact {CONTACT_EMAIL}. Include the
              anonymous user ID shown below, if available, so the correct records can be identified.
            </PolicyText>

            <ThemedView type="backgroundElement" style={styles.idCard}>
              <ThemedText type="smallBold">Anonymous user ID</ThemedText>
              <ThemedText selectable type="code">
                {anonymousId ?? 'Not available yet'}
              </ThemedText>
            </ThemedView>

            <Pressable
              accessibilityRole="button"
              onPress={requestDeletion}
              style={styles.emailButton}>
              <ThemedText type="smallBold" style={styles.lightText}>
                Request data deletion
              </ThemedText>
            </Pressable>
            <PolicyText>
              You may also clear the app&apos;s local storage through your device settings or by
              uninstalling the app. On the web, clear Adaptle&apos;s site data in your browser
              settings. Clearing local data can remove unsynced changes and the anonymous session,
              which may prevent you from accessing that account again. Note the anonymous user ID
              above before clearing storage if you may want to request deletion. Clearing local
              storage alone does not delete already-synchronized Supabase records, so email{' '}
              {CONTACT_EMAIL} for server-side deletion.
            </PolicyText>
            <PolicyText>
              Contact requests are normally retained for six months after resolution unless a
              privacy, legal, security, copyright, or fraud investigation requires longer retention.
            </PolicyText>
          </PolicySection>

          <PolicySection title="7. Children's privacy">
            <PolicyText>
              Adaptle is intended for a general audience and is not directed to children under 13,
              or under 16 where that higher age applies. We do not knowingly collect personal data
              from children. Contact {CONTACT_EMAIL} if a child&apos;s data may have been provided.
            </PolicyText>
          </PolicySection>

          <PolicySection title="8. Changes to this policy">
            <PolicyText>
              We may update this policy when the app or legal requirements change. The effective
              date above will be revised, and material changes will be made available in the app.
            </PolicyText>
          </PolicySection>
        </ScrollView>
      </SafeAreaView>
    </PageTransition>
  );
}

async function getAnonymousId(): Promise<string | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;
  await initializeAnonymousSession();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

function PolicySection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <ThemedText type="smallBold" style={styles.sectionTitle}>
        {title}
      </ThemedText>
      {children}
    </View>
  );
}

function PolicyText({ children }: { children: React.ReactNode }) {
  return (
    <ThemedText type="small" themeColor="textSecondary" style={styles.policyText}>
      {children}
    </ThemedText>
  );
}

function PolicyStrong({ children }: { children: React.ReactNode }) {
  return <ThemedText type="smallBold">{children}</ThemedText>;
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center' },
  safeArea: { flex: 1, maxWidth: MaxContentWidth, width: '100%' },
  content: {
    gap: Spacing.four,
    padding: Spacing.four,
    paddingHorizontal: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.six,
  },
  backButton: { alignSelf: 'flex-start', paddingVertical: Spacing.two },
  brandRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.three,
  },
  section: { gap: Spacing.two },
  sectionTitle: {
    color: '#173E32',
    fontSize: 18,
    lineHeight: 24,
  },
  policyText: { lineHeight: 22 },
  idCard: {
    ...Depth.surface,
    borderRadius: 12,
    gap: Spacing.one,
    padding: Spacing.three,
  },
  emailButton: {
    ...Depth.raised,
    alignItems: 'center',
    backgroundColor: '#173E32',
    borderRadius: 999,
    padding: Spacing.three,
  },
  lightText: { color: '#FFFFFF' },
});
