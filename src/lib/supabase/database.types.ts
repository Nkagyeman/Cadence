export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type ColorToken =
  | 'sky'
  | 'indigo'
  | 'mint'
  | 'amber'
  | 'coral'
  | 'lavender';

export type EnergyLevel = -3 | -2 | -1 | 0 | 1 | 2;

export type ExternalProvider = 'google' | 'apple_ics' | 'shortcut';

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          timezone: string;
          day_start_hour: number;
          day_end_hour: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          timezone?: string;
          day_start_hour?: number;
          day_end_hour?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          timezone?: string;
          day_start_hour?: number;
          day_end_hour?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      tasks: {
        Row: {
          id: string;
          user_id: string;
          title: string;
          notes: string | null;
          completed: boolean;
          completed_at: string | null;
          priority: string;
          category: string;
          scheduled_date: string | null;
          start_minutes: number | null;
          start_at: string | null;
          end_at: string | null;
          duration_minutes: number | null;
          reminder_minutes_before: number | null;
          rrule: string | null;
          dtstart_local: string | null;
          timezone: string;
          series_id: string | null;
          occurrence_key: string | null;
          is_exception: boolean;
          is_cancelled: boolean;
          is_all_day: boolean;
          energy_level: EnergyLevel;
          energy_points_override: number | null;
          icon_key: string | null;
          color_token: ColorToken;
          notification_offsets: number[];
          subtasks: Json;
          external_provider: ExternalProvider | null;
          external_calendar_id: string | null;
          external_event_id: string | null;
          external_etag: string | null;
          external_updated_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          title: string;
          notes?: string | null;
          completed?: boolean;
          completed_at?: string | null;
          priority?: string;
          category?: string;
          scheduled_date?: string | null;
          start_minutes?: number | null;
          start_at?: string | null;
          end_at?: string | null;
          duration_minutes?: number | null;
          reminder_minutes_before?: number | null;
          rrule?: string | null;
          dtstart_local?: string | null;
          timezone?: string;
          series_id?: string | null;
          occurrence_key?: string | null;
          is_exception?: boolean;
          is_cancelled?: boolean;
          is_all_day?: boolean;
          energy_level?: EnergyLevel;
          energy_points_override?: number | null;
          icon_key?: string | null;
          color_token?: ColorToken;
          notification_offsets?: number[];
          subtasks?: Json;
          external_provider?: ExternalProvider | null;
          external_calendar_id?: string | null;
          external_event_id?: string | null;
          external_etag?: string | null;
          external_updated_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          title?: string;
          notes?: string | null;
          completed?: boolean;
          completed_at?: string | null;
          priority?: string;
          category?: string;
          scheduled_date?: string | null;
          start_minutes?: number | null;
          start_at?: string | null;
          end_at?: string | null;
          duration_minutes?: number | null;
          reminder_minutes_before?: number | null;
          rrule?: string | null;
          dtstart_local?: string | null;
          timezone?: string;
          series_id?: string | null;
          occurrence_key?: string | null;
          is_exception?: boolean;
          is_cancelled?: boolean;
          is_all_day?: boolean;
          energy_level?: EnergyLevel;
          energy_points_override?: number | null;
          icon_key?: string | null;
          color_token?: ColorToken;
          notification_offsets?: number[];
          subtasks?: Json;
          external_provider?: ExternalProvider | null;
          external_calendar_id?: string | null;
          external_event_id?: string | null;
          external_etag?: string | null;
          external_updated_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'tasks_series_id_fkey';
            columns: ['series_id'];
            isOneToOne: false;
            referencedRelation: 'tasks';
            referencedColumns: ['id'];
          },
        ];
      };
      habits: {
        Row: {
          id: string;
          user_id: string;
          title: string;
          category: string;
          target_time_minutes: number | null;
          duration_minutes: number;
          reminder_enabled: boolean;
          completed_dates: string[];
          timezone: string;
          energy_level: EnergyLevel;
          color_token: ColorToken;
          icon_key: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          title: string;
          category?: string;
          target_time_minutes?: number | null;
          duration_minutes?: number;
          reminder_enabled?: boolean;
          completed_dates?: string[];
          timezone?: string;
          energy_level?: EnergyLevel;
          color_token?: ColorToken;
          icon_key?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          title?: string;
          category?: string;
          target_time_minutes?: number | null;
          duration_minutes?: number;
          reminder_enabled?: boolean;
          completed_dates?: string[];
          timezone?: string;
          energy_level?: EnergyLevel;
          color_token?: ColorToken;
          icon_key?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      energy_settings: {
        Row: {
          user_id: string;
          enabled: boolean;
          daily_limit: number;
          warning_ratio: number;
          weekday_overrides: Json;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          enabled?: boolean;
          daily_limit?: number;
          warning_ratio?: number;
          weekday_overrides?: Json;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          enabled?: boolean;
          daily_limit?: number;
          warning_ratio?: number;
          weekday_overrides?: Json;
          updated_at?: string;
        };
        Relationships: [];
      };
      calendar_connections: {
        Row: {
          id: string;
          user_id: string;
          provider: 'google';
          account_email: string | null;
          calendar_ids: Json;
          sync_direction: 'one_way' | 'two_way';
          sync_token: string | null;
          webhook_channel_id: string | null;
          webhook_expires_at: string | null;
          last_synced_at: string | null;
          status: 'active' | 'paused' | 'error';
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          provider: 'google';
          account_email?: string | null;
          calendar_ids?: Json;
          sync_direction?: 'one_way' | 'two_way';
          sync_token?: string | null;
          webhook_channel_id?: string | null;
          webhook_expires_at?: string | null;
          last_synced_at?: string | null;
          status?: 'active' | 'paused' | 'error';
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          provider?: 'google';
          account_email?: string | null;
          calendar_ids?: Json;
          sync_direction?: 'one_way' | 'two_way';
          sync_token?: string | null;
          webhook_channel_id?: string | null;
          webhook_expires_at?: string | null;
          last_synced_at?: string | null;
          status?: 'active' | 'paused' | 'error';
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      calendar_connection_secrets: {
        Row: {
          connection_id: string;
          encrypted_access_token: string | null;
          encrypted_refresh_token: string | null;
          token_expires_at: string | null;
          updated_at: string;
        };
        Insert: {
          connection_id: string;
          encrypted_access_token?: string | null;
          encrypted_refresh_token?: string | null;
          token_expires_at?: string | null;
          updated_at?: string;
        };
        Update: {
          connection_id?: string;
          encrypted_access_token?: string | null;
          encrypted_refresh_token?: string | null;
          token_expires_at?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'calendar_connection_secrets_connection_id_fkey';
            columns: ['connection_id'];
            isOneToOne: true;
            referencedRelation: 'calendar_connections';
            referencedColumns: ['id'];
          },
        ];
      };
      integration_tokens: {
        Row: {
          id: string;
          user_id: string;
          kind: 'ics_feed' | 'shortcut_ingest';
          label: string;
          token_hash: string;
          last_used_at: string | null;
          revoked_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          kind: 'ics_feed' | 'shortcut_ingest';
          label: string;
          token_hash: string;
          last_used_at?: string | null;
          revoked_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          kind?: 'ics_feed' | 'shortcut_ingest';
          label?: string;
          token_hash?: string;
          last_used_at?: string | null;
          revoked_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      push_subscriptions: {
        Row: {
          id: string;
          user_id: string;
          endpoint: string;
          p256dh: string;
          auth: string;
          user_agent: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          endpoint: string;
          p256dh: string;
          auth: string;
          user_agent?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          endpoint?: string;
          p256dh?: string;
          auth?: string;
          user_agent?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
