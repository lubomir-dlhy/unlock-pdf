import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { unlockPdf, UnlockResult } from '../lib/unlock-pdf';

interface PickedFile {
  uri: string;
  name: string;
}

type Status =
  | { kind: 'idle' }
  | { kind: 'working' }
  | { kind: 'done'; result: UnlockResult }
  | { kind: 'error'; message: string };

export default function UnlockScreen() {
  const dark = useColorScheme() === 'dark';
  const c = dark ? palette.dark : palette.light;

  const [file, setFile] = useState<PickedFile | null>(null);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });

  useEffect(() => {
    const receiveSharedPdf = () => {
      const payloads = Sharing.getSharedPayloads();
      if (payloads.length === 0) return;
      Sharing.clearSharedPayloads();
      const pdf = payloads.find(
        (payload) => payload.shareType === 'file' && payload.mimeType === 'application/pdf',
      );
      if (!pdf) return;
      setFile({ uri: pdf.value, name: decodeURIComponent(pdf.value.split('/').pop() ?? '') });
      setPassword('');
      setStatus({ kind: 'idle' });
    };
    receiveSharedPdf();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') receiveSharedPdf();
    });
    return () => subscription.remove();
  }, []);

  const pickFile = useCallback(async () => {
    const picked = await DocumentPicker.getDocumentAsync({
      type: 'application/pdf',
      copyToCacheDirectory: true,
    });
    if (picked.canceled) return;
    const asset = picked.assets[0];
    setFile({ uri: asset.uri, name: asset.name });
    setStatus({ kind: 'idle' });
  }, []);

  const unlock = useCallback(async () => {
    if (!file || !password) return;
    Keyboard.dismiss();
    setStatus({ kind: 'working' });
    try {
      const result = await unlockPdf(file.uri, file.name, password);
      setStatus({ kind: 'done', result });
    } catch (error) {
      setStatus({
        kind: 'error',
        message: error instanceof Error ? error.message : 'Something went wrong. Please try again.',
      });
    }
  }, [file, password]);

  const share = useCallback(async () => {
    if (status.kind !== 'done') return;
    await Sharing.shareAsync(status.result.uri, {
      mimeType: 'application/pdf',
      UTI: 'com.adobe.pdf',
      dialogTitle: 'Save unlocked PDF',
    });
  }, [status]);

  const reset = useCallback(() => {
    setFile(null);
    setPassword('');
    setStatus({ kind: 'idle' });
  }, []);

  const canUnlock = !!file && password.length > 0 && status.kind !== 'working';

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: c.background }]}>
      <KeyboardAvoidingView behavior="padding" style={styles.flex}>
        <View style={styles.content}>
          <Text accessibilityRole="header" style={[styles.title, { color: c.text }]}>
            {status.kind === 'done' ? 'PDF unlocked' : 'Unlock PDF'}
          </Text>

          {status.kind === 'done' ? (
            <View style={styles.done}>
              <SymbolView name="checkmark.circle.fill" size={56} tintColor={c.success} />
              <Text style={[styles.fileName, { color: c.text }]} numberOfLines={2}>
                {status.result.name}
              </Text>
              <Pressable
                onPress={share}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.primaryButton,
                  { backgroundColor: c.accent, opacity: pressed ? 0.85 : 1 },
                ]}>
                <Text style={styles.primaryButtonLabel}>Save or share</Text>
              </Pressable>
              <Pressable onPress={reset} hitSlop={8} accessibilityRole="button">
                <Text style={[styles.linkLabel, { color: c.accent }]}>Unlock another PDF</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.form}>
              <Pressable
                onPress={pickFile}
                accessibilityRole="button"
                accessibilityLabel={file ? `Change PDF, ${file.name}` : 'Choose a PDF'}
                style={({ pressed }) => [
                  styles.picker,
                  {
                    backgroundColor: c.card,
                    borderColor: c.border,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}>
                <Text
                  style={[styles.pickerLabel, { color: file ? c.text : c.textSecondary }]}
                  numberOfLines={1}>
                  {file ? file.name : 'Choose a PDF'}
                </Text>
                {file ? (
                  <Text style={[styles.pickerAction, { color: c.accent }]}>Change</Text>
                ) : (
                  <SymbolView name="chevron.right" size={16} tintColor={c.textSecondary} />
                )}
              </Pressable>

              <View style={[styles.passwordRow, { backgroundColor: c.card, borderColor: c.border }]}>
                <TextInput
                  style={[styles.passwordInput, { color: c.text }]}
                  placeholder="PDF password"
                  accessibilityLabel="PDF password"
                  placeholderTextColor={c.textSecondary}
                  value={password}
                  onChangeText={(value) => {
                    setPassword(value);
                    if (status.kind === 'error') setStatus({ kind: 'idle' });
                  }}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="go"
                  onSubmitEditing={unlock}
                />
                <Pressable
                  onPress={() => setShowPassword((v) => !v)}
                  hitSlop={12}
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}>
                  <SymbolView
                    name={showPassword ? 'eye.slash' : 'eye'}
                    size={20}
                    tintColor={c.textSecondary}
                  />
                </Pressable>
              </View>

              {status.kind === 'error' && (
                <Text accessibilityRole="alert" style={[styles.errorLabel, { color: c.error }]}>
                  {status.message}
                </Text>
              )}

              <Pressable
                onPress={unlock}
                disabled={!canUnlock}
                accessibilityRole="button"
                accessibilityLabel="Unlock PDF"
                accessibilityState={{ disabled: !canUnlock, busy: status.kind === 'working' }}
                style={({ pressed }) => [
                  styles.primaryButton,
                  {
                    backgroundColor: c.accent,
                    opacity: !canUnlock ? 0.35 : pressed ? 0.85 : 1,
                  },
                ]}>
                {status.kind === 'working' ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.primaryButtonLabel}>Unlock PDF</Text>
                )}
              </Pressable>
            </View>
          )}

          <Text style={[styles.footer, { color: c.textSecondary }]}>
            Files never leave your iPhone
          </Text>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const palette = {
  light: {
    background: '#F2F3F7',
    card: '#FFFFFF',
    border: '#E2E4EA',
    text: '#16181D',
    textSecondary: '#6E7380',
    accent: '#3B6CF6',
    success: '#2FA163',
    error: '#D64545',
  },
  dark: {
    background: '#0E0F12',
    card: '#1A1C21',
    border: '#2A2D35',
    text: '#F4F5F7',
    textSecondary: '#9BA0AC',
    accent: '#5B86FF',
    success: '#46C07F',
    error: '#F26D6D',
  },
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  content: {
    flex: 1,
    paddingHorizontal: 24,
    justifyContent: 'center',
    gap: 32,
  },
  title: {
    fontSize: 30,
    fontWeight: '700',
    letterSpacing: -0.5,
    textAlign: 'center',
  },
  form: { gap: 14 },
  picker: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderWidth: 1.5,
    borderRadius: 16,
    paddingHorizontal: 18,
    paddingVertical: 18,
  },
  pickerLabel: {
    flex: 1,
    fontSize: 16,
    fontWeight: '500',
  },
  pickerAction: {
    fontSize: 15,
    fontWeight: '500',
  },
  passwordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1.5,
    borderRadius: 16,
    paddingHorizontal: 18,
  },
  passwordInput: {
    flex: 1,
    fontSize: 16,
    paddingVertical: 17,
  },
  errorLabel: {
    fontSize: 14,
    paddingHorizontal: 4,
  },
  primaryButton: {
    alignItems: 'center',
    borderRadius: 16,
    paddingVertical: 16,
    alignSelf: 'stretch',
  },
  primaryButtonLabel: {
    color: '#fff',
    fontSize: 17,
    fontWeight: '600',
  },
  done: {
    alignItems: 'center',
    gap: 20,
  },
  fileName: {
    fontSize: 16,
    textAlign: 'center',
  },
  linkLabel: {
    fontSize: 15,
    fontWeight: '500',
    padding: 6,
  },
  footer: {
    fontSize: 13,
    textAlign: 'center',
  },
});
