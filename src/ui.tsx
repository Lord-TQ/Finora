import React, { createContext, useContext, useState } from "react";
import {
  Text,
  View,
  Pressable,
  TextInput,
  StyleProp,
  ViewStyle,
  TextStyle,
  Modal,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { X, ArrowUpRight, LucideIcon } from "lucide-react-native";
export const light = {
  bg: "#f6f7f3",
  card: "#ffffff",
  ink: "#233b32",
  muted: "#7c8780",
  border: "#e8ece6",
  green: "#226347",
  pale: "#edf3e9",
  soft: "#f8f9f6",
  red: "#bf6557",
};
export const dark = {
  bg: "#111e18",
  card: "#1c2c23",
  ink: "#eef3ea",
  muted: "#a1b0a5",
  border: "#304238",
  green: "#9bcc99",
  pale: "#2b4432",
  soft: "#203127",
  red: "#edab9b",
};
export const Theme = createContext(light);
export const useTheme = () => useContext(Theme);
export function T({
  children,
  style,
  muted = false,
  ...props
}: React.ComponentProps<typeof Text> & { muted?: boolean }) {
  const c = useTheme();
  return (
    <Text
      {...props}
      style={[
        {
          color: muted ? c.muted : c.ink,
          fontSize: 14,
          fontFamily:
            Platform.OS === "web" ? "Inter, Segoe UI, sans-serif" : undefined,
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}
export function Row({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      style={[{ flexDirection: "row", alignItems: "center", gap: 12 }, style]}
    >
      {children}
    </View>
  );
}
export function Card({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const c = useTheme();
  return (
    <View
      style={[
        {
          backgroundColor: c.card,
          borderRadius: 20,
          padding: 24,
          borderWidth: 1,
          borderColor: c.border,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}
export function Button({
  title,
  onPress,
  icon: Icon,
  variant = "primary",
  small,
  disabled,
  style,
}: {
  title: string;
  onPress: () => void;
  icon?: LucideIcon;
  variant?: "primary" | "secondary" | "ghost";
  small?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const c = useTheme(),
    [hover, setHover] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      disabled={disabled}
      onPress={onPress}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      style={({ pressed }) => [
        {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          paddingVertical: small ? 9 : 13,
          paddingHorizontal: small ? 12 : 18,
          minHeight: small ? 36 : 46,
          borderRadius: 11,
          backgroundColor:
            variant === "primary"
              ? c.green
              : variant === "secondary"
                ? c.pale
                : "transparent",
          opacity: disabled ? 0.45 : pressed ? 0.7 : hover ? 0.85 : 1,
          borderWidth: variant === "secondary" ? 1 : 0,
          borderColor: c.border,
        },
        style,
      ]}
    >
      {Icon && (
        <Icon
          size={small ? 15 : 17}
          color={variant === "primary" ? c.bg : c.green}
          strokeWidth={1.8}
        />
      )}
      <T
        style={{
          fontSize: small ? 12 : 13,
          fontWeight: "600",
          color: variant === "primary" ? c.bg : c.green,
        }}
      >
        {title}
      </T>
    </Pressable>
  );
}
export function IconButton({
  icon: Icon,
  label,
  onPress,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
}) {
  const c = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        padding: 12,
        borderWidth: 1,
        borderColor: c.border,
        borderRadius: 12,
        backgroundColor: c.card,
      }}
    >
      <Icon size={18} color={c.ink} strokeWidth={1.7} />
    </Pressable>
  );
}
export function Field({
  label,
  value,
  onChangeText,
  placeholder,
  numeric,
  secure,
  style,
}: {
  label: string;
  value: string;
  onChangeText: (s: string) => void;
  placeholder?: string;
  numeric?: boolean;
  secure?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const c = useTheme();
  return (
    <View style={[{ gap: 8 }, style]}>
      <T style={{ fontSize: 12, fontWeight: "600" }}>{label}</T>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={c.muted}
        secureTextEntry={secure}
        autoCapitalize="none"
        keyboardType={numeric ? "decimal-pad" : "default"}
        style={{
          backgroundColor: c.soft,
          borderColor: c.border,
          borderWidth: 1,
          borderRadius: 10,
          padding: 13,
          fontSize: 14,
          color: c.ink,
          minHeight: 47,
        }}
      />
    </View>
  );
}
export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected?: boolean;
  onPress: () => void;
}) {
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={{
        borderWidth: 1,
        borderColor: selected ? c.green : c.border,
        backgroundColor: selected ? c.pale : c.card,
        paddingHorizontal: 13,
        paddingVertical: 10,
        borderRadius: 10,
      }}
    >
      <T
        style={{
          fontSize: 12,
          color: selected ? c.green : c.muted,
          fontWeight: selected ? "600" : "400",
        }}
      >
        {label}
      </T>
    </Pressable>
  );
}
export function Progress({
  value,
  color,
  height = 6,
}: {
  value: number;
  color?: string;
  height?: number;
}) {
  const c = useTheme();
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{
        min: 0,
        max: 100,
        now: Math.round(Math.min(1, Math.max(0, value)) * 100),
      }}
      style={{
        height,
        backgroundColor: c.border,
        borderRadius: height,
        overflow: "hidden",
      }}
    >
      <View
        style={{
          height,
          width: `${Math.min(1, Math.max(0, value)) * 100}%`,
          backgroundColor: color || c.green,
          borderRadius: height,
        }}
      />
    </View>
  );
}
export function SectionTitle({
  title,
  action,
  onPress,
}: {
  title: string;
  action?: string;
  onPress?: () => void;
}) {
  const c = useTheme();
  return (
    <Row style={{ justifyContent: "space-between", marginBottom: 20 }}>
      <T style={{ fontSize: 16, fontWeight: "600", letterSpacing: -0.3 }}>
        {title}
      </T>
      {action && (
        <Pressable accessibilityRole="button" onPress={onPress}>
          <Row style={{ gap: 5 }}>
            <T style={{ color: c.green, fontSize: 12, fontWeight: "500" }}>
              {action}
            </T>
            <ArrowUpRight color={c.green} size={14} />
          </Row>
        </Pressable>
      )}
    </Row>
  );
}
export function Avatar({
  initials,
  color,
  size = 34,
}: {
  initials: string;
  color: string;
  size?: number;
}) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: color,
        alignItems: "center",
        justifyContent: "center",
        borderWidth: 2,
        borderColor: "#fff",
      }}
    >
      <T style={{ fontSize: size / 3.2, color: "#415443", fontWeight: "600" }}>
        {initials}
      </T>
    </View>
  );
}
export function Empty({
  title,
  description,
  action,
  onPress,
}: {
  title: string;
  description: string;
  action?: string;
  onPress?: () => void;
}) {
  return (
    <View style={{ alignItems: "center", paddingVertical: 35, gap: 12 }}>
      <T style={{ fontSize: 18, fontWeight: "600" }}>{title}</T>
      <T muted style={{ textAlign: "center", maxWidth: 310, lineHeight: 22 }}>
        {description}
      </T>
      {action && onPress && (
        <Button title={action} onPress={onPress} variant="secondary" />
      )}
    </View>
  );
}
export function Sheet({
  title,
  subtitle,
  children,
  onClose,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  onClose: () => void;
}) {
  const c = useTheme();
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{
          flex: 1,
          backgroundColor: "#10261f88",
          justifyContent: "center",
          alignItems: "center",
          padding: 16,
        }}
      >
        <View
          accessibilityViewIsModal
          style={{
            width: "100%",
            maxWidth: 600,
            maxHeight: "92%",
            backgroundColor: c.card,
            borderRadius: 24,
            overflow: "hidden",
          }}
        >
          <Row
            style={{
              padding: 24,
              borderBottomWidth: 1,
              borderColor: c.border,
              justifyContent: "space-between",
            }}
          >
            <View style={{ flex: 1, gap: 5 }}>
              <T
                style={{ fontSize: 23, fontWeight: "600", letterSpacing: -0.7 }}
              >
                {title}
              </T>
              {subtitle && (
                <T muted style={{ fontSize: 12 }}>
                  {subtitle}
                </T>
              )}
            </View>
            <IconButton icon={X} label="Close dialog" onPress={onClose} />
          </Row>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 24, gap: 20 }}
          >
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
