import { StyleSheet, View, TouchableOpacity, Animated, Platform } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useThemeColor } from '@/hooks/use-theme-color';

type EvaluationHeaderProps = {
  title: string;
  onSave: () => void;
  headerOpacity?: Animated.Value;
};

export function EvaluationHeader({ title, onSave, headerOpacity }: EvaluationHeaderProps) {
  const router = useRouter();
  const primaryColor = useThemeColor({}, 'primary');

  return (
    <Animated.View style={[styles.headerContainer, { opacity: headerOpacity || 1 }]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={primaryColor} />
        </TouchableOpacity>
        <View style={styles.titleContainer}>
          <ThemedText type="title" style={styles.title}>
            {title}
          </ThemedText>
        </View>
        <TouchableOpacity
          style={styles.saveButtonHeader}
          onPress={onSave}
          activeOpacity={0.7}
        >
          <Ionicons name="checkmark" size={28} color="#4CAF50" />
        </TouchableOpacity>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  headerContainer: {
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
    paddingTop: Platform.OS === 'ios' ? 60 : 40,
    paddingBottom: 20,
    paddingHorizontal: 16,
    minHeight: Platform.OS === 'ios' ? 100 : 80,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 3,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    position: 'relative',
    minHeight: 40,
  },
  backButton: {
    padding: 8,
    width: 40,
    alignItems: 'flex-start',
  },
  titleContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'absolute',
    left: 0,
    right: 0,
    paddingVertical: 2,
  },
  title: {
    textAlign: 'center',
    includeFontPadding: true,
    textAlignVertical: 'center',
    lineHeight: 32,
    fontSize: 28,
  },
  saveButtonHeader: {
    padding: 8,
    width: 40,
    alignItems: 'flex-end',
  },
});
