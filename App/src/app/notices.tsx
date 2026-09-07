import React from 'react';
import { View, FlatList, StyleSheet, ActivityIndicator, RefreshControl, Pressable } from 'react-native';
import { Text } from '@/components/ui/text';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';

import { getNotices, markNoticeRead } from '@/services';
import { colors, radius, spacing, featureTones, fonts } from '@/lib/theme';
import { formatDate, humanize } from '@/lib/format';
import { Badge, Card, EmptyState, type BadgeTone } from '@/components/ui';
import { ScreenHeader } from '@/components/screen-header';

const PRIORITY_TONE: Record<string, BadgeTone> = {
  URGENT: 'critical',
  HIGH: 'warning',
  NORMAL: 'neutral',
  LOW: 'neutral',
};

export default function NoticesScreen() {
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = React.useState<string | null>(null);

  const query = useQuery({ queryKey: ['notices'], queryFn: () => getNotices({ limit: 40 }) });

  const markRead = useMutation({
    mutationFn: (id: string) => markNoticeRead(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notices'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  /** Opening a notice is what "read" means, so the receipt is sent on expand. */
  const toggle = (item: { id: string; isRead?: boolean }) => {
    const next = expanded === item.id ? null : item.id;
    setExpanded(next);
    if (next && !item.isRead) markRead.mutate(item.id);
  };

  const rows = query.data?.items ?? [];

  return (
    <View style={styles.flex}>
      <ScreenHeader title="Notice board" subtitle="Announcements from HR" />

      {query.isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.brandStrong} />
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item, i) => item.id ?? String(i)}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={query.isRefetching}
              onRefresh={() => query.refetch()}
              tintColor={colors.brandStrong}
            />
          }
          ListEmptyComponent={
            <EmptyState
              title="Nothing on the board"
              message="Announcements from HR will appear here."
              icon={<Ionicons name="megaphone-outline" size={24} color={colors.inkMuted} />}
            />
          }
          renderItem={({ item }) => {
            const open = expanded === item.id;
            return (
              <Pressable onPress={() => toggle(item)}>
                <Card
                  style={[styles.card, !item.isRead && styles.cardUnread]}
                  accent={
                    item.priority === 'URGENT' || item.priority === 'HIGH'
                      ? colors.critical
                      : featureTones.notices.fg
                  }>
                  <View style={styles.top}>
                    {!item.isRead ? <View style={styles.unreadDot} /> : null}
                    <Text style={styles.title} numberOfLines={open ? undefined : 2}>
                      {item.title}
                    </Text>
                    <Ionicons
                      name={open ? 'chevron-up' : 'chevron-down'}
                      size={17}
                      color={colors.inkMuted}
                    />
                  </View>

                  <View style={styles.metaRow}>
                    {item.priority && item.priority !== 'NORMAL' ? (
                      <Badge
                        label={humanize(item.priority)}
                        tone={PRIORITY_TONE[item.priority] ?? 'neutral'}
                      />
                    ) : null}
                    {item.isPinned ? <Badge label="Pinned" tone="info" /> : null}
                    <Text style={styles.date}>
                      {formatDate(item.publishAt ?? item.createdAt)}
                    </Text>
                  </View>

                  {/*
                    Collapsed shows the summary HR wrote for scanning; expanded
                    shows the full notice. Falling back between them means a
                    notice with only one of the two still reads properly.
                  */}
                  <Text style={styles.content} numberOfLines={open ? undefined : 2}>
                    {open ? (item.content ?? item.summary) : (item.summary ?? item.content)}
                  </Text>

                  {!open ? <Text style={styles.more}>Tap to read</Text> : null}
                </Card>
              </Pressable>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.plane },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  list: { padding: spacing.lg, gap: spacing.sm },
  card: { gap: 8 },
  cardUnread: { borderColor: colors.brandTintStrong, backgroundColor: colors.surface },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.accent,
    marginTop: 6,
  },
  title: { flex: 1, fontSize: 13.5, fontFamily: fonts.bold, fontWeight: '700', color: colors.ink, lineHeight: 19 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 7, flexWrap: 'wrap' },
  date: { fontSize: 10, color: colors.inkMuted, fontFamily: fonts.semibold, fontWeight: '600' },
  content: { fontFamily: fonts.regular, fontSize: 12, color: colors.ink2, lineHeight: 18 },
  more: { fontSize: 10.5, color: colors.brandStrong, fontFamily: fonts.bold, fontWeight: '700' },
});
