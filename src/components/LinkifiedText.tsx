import React from "react";
import { Linking, StyleProp, Text, TextStyle } from "react-native";

// http(s)://… или www.… ; хвостовую пунктуацию в ссылку не берём
const URL_RE = /((?:https?:\/\/|www\.)[^\s<>"']*[^\s<>"'.,;:!?)\]])/gi;

interface Props {
  text: string;
  /** делать ссылки кликабельными (в AVYRON это функция Premium) */
  links?: boolean;
  linkColor: string;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
}

/** Текст со ссылками. Открываются только http/https. */
export const LinkifiedText: React.FC<Props> = ({ text, links = true, linkColor, style, numberOfLines }) => {
  if (!links) {
    return (
      <Text style={style} numberOfLines={numberOfLines}>
        {text}
      </Text>
    );
  }
  const parts = text.split(URL_RE);
  return (
    <Text style={style} numberOfLines={numberOfLines}>
      {parts.map((p, i) => {
        // при split с группой ссылки стоят на нечётных местах
        if (i % 2 === 0) return p;
        const href = /^www\./i.test(p) ? `https://${p}` : p;
        return (
          <Text key={i} onPress={() => Linking.openURL(href).catch(() => {})} style={{ color: linkColor, textDecorationLine: "underline" }}>
            {p}
          </Text>
        );
      })}
    </Text>
  );
};
