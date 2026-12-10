export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      detected_moments: {
        Row: {
          category: string | null
          created_at: string
          end_sec: number
          id: string
          job_id: string
          rank: number | null
          reason: string
          score: number
          segment_idx: number
          selected: boolean
          start_sec: number
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          created_at?: string
          end_sec: number
          id?: string
          job_id: string
          rank?: number | null
          reason: string
          score: number
          segment_idx: number
          selected?: boolean
          start_sec: number
          title: string
          user_id: string
        }
        Update: {
          category?: string | null
          created_at?: string
          end_sec?: number
          id?: string
          job_id?: string
          rank?: number | null
          reason?: string
          score?: number
          segment_idx?: number
          selected?: boolean
          start_sec?: number
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "detected_moments_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "video_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      generated_clips: {
        Row: {
          created_at: string
          description: string
          duration_seconds: number
          end_sec: number
          id: string
          job_id: string
          moment_id: string
          rank: number
          size_bytes: number | null
          start_sec: number
          storage_path: string
          title: string
          user_id: string
          video_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description: string
          duration_seconds: number
          end_sec: number
          id?: string
          job_id: string
          moment_id: string
          rank: number
          size_bytes?: number | null
          start_sec: number
          storage_path: string
          title: string
          user_id: string
          video_id: string
        }
        Update: {
          created_at?: string
          description?: string
          duration_seconds?: number
          end_sec?: number
          id?: string
          job_id?: string
          moment_id?: string
          rank?: number
          size_bytes?: number | null
          start_sec?: number
          storage_path?: string
          title?: string
          user_id?: string
          video_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "generated_clips_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "video_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "generated_clips_moment_id_fkey"
            columns: ["moment_id"]
            isOneToOne: true
            referencedRelation: "detected_moments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "generated_clips_video_id_fkey"
            columns: ["video_id"]
            isOneToOne: false
            referencedRelation: "videos"
            referencedColumns: ["id"]
          },
        ]
      }
      job_segments: {
        Row: {
          analyzed: boolean
          end_sec: number
          id: string
          idx: number
          job_id: string
          start_sec: number
          transcribed: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          analyzed?: boolean
          end_sec: number
          id?: string
          idx: number
          job_id: string
          start_sec: number
          transcribed?: boolean
          user_id: string
        }
        Update: {
          analyzed?: boolean
          end_sec?: number
          id?: string
          idx?: number
          job_id?: string
          start_sec?: number
          transcribed?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_segments_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "video_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      transcripts: {
        Row: {
          created_at: string
          end_sec: number
          id: string
          job_id: string
          lines: NonNullable<Json>
          segment_idx: number
          start_sec: number
          text: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          end_sec: number
          id?: string
          job_id: string
          lines?: NonNullable<Json>
          segment_idx: number
          start_sec: number
          text?: string
          user_id: string
        }
        Update: {
          created_at?: string
          end_sec?: number
          id?: string
          job_id?: string
          lines?: NonNullable<Json>
          segment_idx?: number
          start_sec?: number
          text?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "transcripts_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "video_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      user_settings: {
        Row: {
          default_clip_count: number
          max_clip_seconds: number
          max_upload_gb: number
          min_clip_seconds: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          default_clip_count?: number
          max_clip_seconds?: number
          max_upload_gb?: number
          min_clip_seconds?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          default_clip_count?: number
          max_clip_seconds?: number
          max_upload_gb?: number
          min_clip_seconds?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      video_jobs: {
        Row: {
          attempts: number
          clips_extracted: number
          clips_selected: number
          completed_at: string | null
          created_at: string
          error: string | null
          id: string
          lease_expires_at: string | null
          progress: number
          requested_clips: number
          result_note: string | null
          segment_count: number
          segments_analyzed: number
          segments_transcribed: number
          stage: string
          started_at: string | null
          status: string
          updated_at: string
          user_id: string
          video_id: string
          worker_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          clips_extracted?: number
          clips_selected?: number
          completed_at?: string | null
          created_at?: string
          error?: string | null
          id?: string
          lease_expires_at?: string | null
          progress?: number
          requested_clips: number
          result_note?: string | null
          segment_count?: number
          segments_analyzed?: number
          segments_transcribed?: number
          stage?: string
          started_at?: string | null
          status?: string
          updated_at?: string
          user_id: string
          video_id: string
          worker_id?: string | null
        }
        Update: {
          attempts?: number
          clips_extracted?: number
          clips_selected?: number
          completed_at?: string | null
          created_at?: string
          error?: string | null
          id?: string
          lease_expires_at?: string | null
          progress?: number
          requested_clips?: number
          result_note?: string | null
          segment_count?: number
          segments_analyzed?: number
          segments_transcribed?: number
          stage?: string
          started_at?: string | null
          status?: string
          updated_at?: string
          user_id?: string
          video_id?: string
          worker_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "video_jobs_video_id_fkey"
            columns: ["video_id"]
            isOneToOne: false
            referencedRelation: "videos"
            referencedColumns: ["id"]
          },
        ]
      }
      videos: {
        Row: {
          created_at: string
          duration_seconds: number | null
          error: string | null
          file_name: string
          id: string
          mime_type: string | null
          size_bytes: number
          source_url: string | null
          storage_path: string
          updated_at: string
          upload_status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          duration_seconds?: number | null
          error?: string | null
          file_name: string
          id?: string
          mime_type?: string | null
          size_bytes: number
          source_url?: string | null
          storage_path: string
          updated_at?: string
          upload_status?: string
          user_id: string
        }
        Update: {
          created_at?: string
          duration_seconds?: number | null
          error?: string | null
          file_name?: string
          id?: string
          mime_type?: string | null
          size_bytes?: number
          source_url?: string | null
          storage_path?: string
          updated_at?: string
          upload_status?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      claim_next_job: {
        Args: { _lease_seconds: number; _worker: string }
        Returns: {
          attempts: number
          clips_extracted: number
          clips_selected: number
          completed_at: string | null
          created_at: string
          error: string | null
          id: string
          lease_expires_at: string | null
          progress: number
          requested_clips: number
          result_note: string | null
          segment_count: number
          segments_analyzed: number
          segments_transcribed: number
          stage: string
          started_at: string | null
          status: string
          updated_at: string
          user_id: string
          video_id: string
          worker_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "video_jobs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_next_job_v2: {
        Args: {
          _lease_seconds: number
          _supports_links: boolean
          _worker: string
        }
        Returns: {
          attempts: number
          clips_extracted: number
          clips_selected: number
          completed_at: string | null
          created_at: string
          error: string | null
          id: string
          lease_expires_at: string | null
          progress: number
          requested_clips: number
          result_note: string | null
          segment_count: number
          segments_analyzed: number
          segments_transcribed: number
          stage: string
          started_at: string | null
          status: string
          updated_at: string
          user_id: string
          video_id: string
          worker_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "video_jobs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
