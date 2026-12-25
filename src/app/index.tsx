import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  NotEncryptedError,
  unlockPdf,
  UnlockResult,
  UnreadableFileError,
  UnsupportedProtectionError,
  WrongPasswordError,
} from '../lib/unlock-pdf';

interface PickedFile {
  uri: string;
  name: string;
}

type Status =
  | { kind: 'idle' }
  | { kind: 'working' }
  | { kind: 'done'; result: UnlockResult; shareFailed?: boolean }
  | { kind: 'error'; cause: 'picker' | 'file' | 'password' | 'other'; message: string };

function toErrorStatus(error: unknown): Status {
  if (error instanceof WrongPasswordError) {
    return { kind: 'error', cause: 'password', message: error.message };
  }
  if (
    error instanceof NotEncryptedError ||
    error instanceof UnreadableFileError ||
    error instanceof UnsupportedProtectionError
  ) {
    return { kind: 'error', cause: 'file', message: error.message };
  }
  return {
    kind: 'error',
    cause: 'other',
    message: 'The PDF could not be unlocked. Please try again.',
  };
}

function nameFromUri(uri: string): string {
  const name = uri.split('/').pop() ?? '';
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

export default function UnlockScreen() {
  const dark = useColorScheme() === 'dark';
  const c = dark ? palette.dark : palette.light;

  const [file, setFile] = useState<PickedFile | null>(null);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const { height } = useWindowDimensions();

  // A PDF can be shared into the app while another is being unlocked; only the
  // latest run may change the screen.
  const run = useRef(0);
  const systemSheetOpen = useRef(false);

  useEffect(() => {
    const receiveSharedPdf = () => {
      const payloads = Sharing.getSharedPayloads();
      if (payloads.length === 0) return;
      Sharing.clearSharedPayloads();
      const pdf = payloads.find(
        (payload) => payload.shareType === 'file' && payload.mimeType === 'application/pdf',
      );
      if (!pdf) return;
      run.current++;
      setFile({ uri: pdf.value, name: nameFromUri(pdf.value) });
      setPassword('');
      setShowPassword(false);
      setStatus({ kind: 'idle' });
    };
    receiveSharedPdf();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') receiveSharedPdf();
    });
    return () => subscription.remove();
  }, []);

  const pickFile = useCallback(async () => {
    if (systemSheetOpen.current) return;
    systemSheetOpen.current = true;
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        copyToCacheDirectory: true,
      });
      if (picked.canceled) return;
      const asset = picked.assets[0];
      setFile({ uri: asset.uri, name: asset.name });
      setStatus({ kind: 'idle' });
    } catch {
      setStatus({
        kind: 'error',
        cause: 'picker',
        message: 'The file could not be opened. Please try again.',
      });
    } finally {
      systemSheetOpen.current = false;
    }
  }, []);

  const working = status.kind === 'working';
  const error = status.kind === 'error' ? status : null;
  const pickerError = error?.cause === 'picker' ? error.message : null;
  const passwordError = error?.cause === 'password' ? error.message : null;
  const canUnlock = !!file && password.length > 0 && !working;

  const unlock = useCallback(async () => {
    if (!file || !canUnlock) return;
    const thisRun = ++run.current;
    Keyboard.dismiss();
    setStatus({ kind: 'working' });
    let next: Status;
    try {
      next = { kind: 'done', result: await unlockPdf(file.uri, file.name, password) };
    } catch (error) {
      next = toErrorStatus(error);
    }
    if (thisRun === run.current) setStatus(next);
  }, [file, password, canUnlock]);

  const share = useCallback(async () => {
    if (status.kind !== 'done' || systemSheetOpen.current) return;
    const { result } = status;
    systemSheetOpen.current = true;
    let shareFailed = false;
    try {
      await Sharing.shareAsync(result.uri, {
        mimeType: 'application/pdf',
        UTI: 'com.adobe.pdf',
        dialogTitle: 'Save unlocked PDF',
      });
    } catch {
      shareFailed = true;
    } finally {
      systemSheetOpen.current = false;
    }
    setStatus((current) =>
      current.kind === 'done' && current.result === result
        ? { kind: 'done', result, shareFailed }
        : current,
    );
  }, [status]);

  const reset = useCallback(() => {
    setFile(null);
    setPassword('');
    setShowPassword(false);
    setStatus({ kind: 'idle' });
  }, []);

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: c.background }]}>
      <KeyboardAvoidingView behavior="padding" style={styles.flex}>
        <ScrollView
          contentContainerStyle={[styles.content, { paddingTop: height * 0.14 }]}
          keyboardShouldPersistTaps="handled"
          alwaysBounceVertical={false}>
          <Text accessibilityRole="header" style={[styles.title, { color: c.text }]}>
            {status.kind === 'done' ? 'PDF unlocked' : 'Unlock PDF'}
          </Text>

          {status.kind === 'done' ? (
            <View style={styles.form}>
              <View style={[styles.box, { backgroundColor: c.card, borderColor: c.border }]}>
                <SymbolView name="checkmark.circle.fill" size={20} tintColor={c.success} />
                <Text
                  style={[styles.fileName, { color: c.text }]}
                  numberOfLines={2}
                  ellipsizeMode="middle">
                  {status.result.name}
                </Text>
              </View>
              <Pressable
                onPress={share}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.primaryButton,
                  { backgroundColor: c.accent, opacity: pressed ? 0.85 : 1 },
                ]}>
                <Text style={styles.primaryButtonLabel}>Save or share</Text>
              </Pressable>
              {status.shareFailed && (
                <Text accessibilityRole="alert" style={[styles.errorLabel, { color: c.error }]}>
                  The PDF could not be shared. Please try again.
                </Text>
              )}
              <Pressable onPress={reset} accessibilityRole="button" style={styles.linkButton}>
                <Text style={[styles.linkLabel, { color: c.accent }]}>Unlock another PDF</Text>
              </Pressable>
            </View>
          ) : !file ? (
            <View style={styles.form}>
              <Pressable
                onPress={pickFile}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.primaryButton,
                  { backgroundColor: c.accent, opacity: pressed ? 0.85 : 1 },
                ]}>
                <Text style={styles.primaryButtonLabel}>Choose a PDF</Text>
              </Pressable>
              {pickerError && (
                <Text accessibilityRole="alert" style={[styles.errorLabel, { color: c.error }]}>
                  {pickerError}
                </Text>
              )}
            </View>
          ) : error?.cause === 'file' ? (
            <View style={styles.form}>
              <View style={[styles.box, { backgroundColor: c.card, borderColor: c.error }]}>
                <Text
                  style={[styles.fileName, { color: c.text }]}
                  numberOfLines={2}
                  ellipsizeMode="middle">
                  {file.name}
                </Text>
              </View>
              <Text accessibilityRole="alert" style={[styles.errorLabel, { color: c.error }]}>
                {error.message}
              </Text>
              <Pressable
                onPress={pickFile}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.primaryButton,
                  { backgroundColor: c.accent, opacity: pressed ? 0.85 : 1 },
                ]}>
                <Text style={styles.primaryButtonLabel}>Choose another PDF</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.form}>
              <Pressable
                onPress={pickFile}
                disabled={working}
                accessibilityRole="button"
                accessibilityLabel={`Change PDF, ${file.name}`}
                accessibilityState={{ disabled: working }}
                style={({ pressed }) => [
                  styles.box,
                  {
                    backgroundColor: c.card,
                    borderColor: c.border,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}>
                <Text
                  style={[styles.fileName, { color: c.text }]}
                  numberOfLines={2}
                  ellipsizeMode="middle">
                  {file.name}
                </Text>
                <Text style={[styles.linkLabel, { color: working ? c.textSecondary : c.accent }]}>
                  Change
                </Text>
              </Pressable>
              {pickerError && (
                <Text accessibilityRole="alert" style={[styles.errorLabel, { color: c.error }]}>
                  {pickerError}
                </Text>
              )}

              <View
                style={[
                  styles.box,
                  styles.passwordRow,
                  { backgroundColor: c.card, borderColor: passwordError ? c.error : c.border },
                ]}>
                <TextInput
                  style={[styles.passwordInput, { color: c.text }]}
                  placeholder="PDF password"
                  accessibilityLabel="PDF password"
                  placeholderTextColor={c.textSecondary}
                  value={password}
                  editable={!working}
                  onChangeText={(value) => {
                    setPassword(value);
                    if (error) setStatus({ kind: 'idle' });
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
              {passwordError && (
                <Text accessibilityRole="alert" style={[styles.errorLabel, { color: c.error }]}>
                  {passwordError}
                </Text>
              )}

              <Pressable
                onPress={unlock}
                disabled={!canUnlock}
                accessibilityRole="button"
                accessibilityState={{ disabled: !canUnlock, busy: working }}
                style={({ pressed }) => [
                  styles.primaryButton,
                  {
                    backgroundColor: c.accent,
                    opacity: working ? 1 : !canUnlock ? 0.35 : pressed ? 0.85 : 1,
                  },
                ]}>
                {working && <ActivityIndicator color="#fff" />}
                <Text style={styles.primaryButtonLabel}>
                  {working ? 'Unlocking…' : 'Unlock PDF'}
                </Text>
              </Pressable>
              {error?.cause === 'other' && (
                <Text accessibilityRole="alert" style={[styles.errorLabel, { color: c.error }]}>
                  {error.message}
                </Text>
              )}
            </View>
          )}

          <Text style={[styles.footer, { color: c.textSecondary }]}>
            Files never leave your iPhone
          </Text>
        </ScrollView>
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
    error: '#C73636',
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
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingBottom: 16,
    gap: 32,
  },
  title: {
    fontSize: 30,
    fontWeight: '700',
    letterSpacing: -0.5,
    textAlign: 'center',
  },
  form: { gap: 14 },
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderWidth: 1.5,
    borderRadius: 16,
    paddingHorizontal: 18,
    paddingVertical: 18,
  },
  fileName: {
    flex: 1,
    fontSize: 16,
    fontWeight: '500',
  },
  passwordRow: { paddingVertical: 0 },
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderRadius: 16,
    paddingVertical: 16,
  },
  primaryButtonLabel: {
    color: '#fff',
    fontSize: 17,
    fontWeight: '600',
  },
  linkButton: {
    alignSelf: 'center',
    padding: 12,
  },
  linkLabel: {
    fontSize: 15,
    fontWeight: '500',
  },
  footer: {
    marginTop: 'auto',
    fontSize: 13,
    textAlign: 'center',
  },
});
