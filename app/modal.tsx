import { Link, useRouter } from 'expo-router';
import { StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { TuSaludScreenShell } from '@/components/layout/TuSaludScreenShell';

export default function ModalScreen() {
  const router = useRouter();

  return (
    <TuSaludScreenShell title="Modal" onBack={() => router.back()}>
      <ThemedText type="default">This is a modal</ThemedText>
      <Link href="/" dismissTo style={styles.link}>
        <ThemedText type="link">Go to home screen</ThemedText>
      </Link>
    </TuSaludScreenShell>
  );
}

const styles = StyleSheet.create({
  link: {
    marginTop: 15,
    paddingVertical: 15,
  },
});
