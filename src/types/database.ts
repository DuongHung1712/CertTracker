export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      ai_feature_flags: {
        Row: {
          daily_limit: number
          enabled: boolean
          feature: string
        }
        Insert: {
          daily_limit: number
          enabled?: boolean
          feature: string
        }
        Update: {
          daily_limit?: number
          enabled?: boolean
          feature?: string
        }
        Relationships: []
      }
      ai_usage: {
        Row: {
          cost_micro_usd: number | null
          created_at: string
          day: string
          feature: string
          id: string
          input_tokens: number | null
          member_code: string
          outcome: string
          output_tokens: number | null
        }
        Insert: {
          cost_micro_usd?: number | null
          created_at?: string
          day: string
          feature: string
          id?: string
          input_tokens?: number | null
          member_code: string
          outcome: string
          output_tokens?: number | null
        }
        Update: {
          cost_micro_usd?: number | null
          created_at?: string
          day?: string
          feature?: string
          id?: string
          input_tokens?: number | null
          member_code?: string
          outcome?: string
          output_tokens?: number | null
        }
        Relationships: []
      }
      career_roles: {
        Row: {
          created_at: string
          id: string
          name: string
          sort_order: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          sort_order: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      cert_types: {
        Row: {
          created_at: string
          id: string
          name: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      certificates: {
        Row: {
          catalogue_status: string
          cert_type_id: string | null
          course_id: string | null
          created_at: string
          id: string
          kind: Database["public"]["Enums"]["certificate_kind"]
          level: string | null
          name: string
          proposal_reason: string | null
          proposed_by: string | null
          proposed_provider: string | null
          provider_id: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          updated_at: string
          url: string | null
          validity_months: number | null
        }
        Insert: {
          catalogue_status?: string
          cert_type_id?: string | null
          course_id?: string | null
          created_at?: string
          id?: string
          kind: Database["public"]["Enums"]["certificate_kind"]
          level?: string | null
          name: string
          proposal_reason?: string | null
          proposed_by?: string | null
          proposed_provider?: string | null
          provider_id?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          updated_at?: string
          url?: string | null
          validity_months?: number | null
        }
        Update: {
          catalogue_status?: string
          cert_type_id?: string | null
          course_id?: string | null
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["certificate_kind"]
          level?: string | null
          name?: string
          proposal_reason?: string | null
          proposed_by?: string | null
          proposed_provider?: string | null
          provider_id?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          updated_at?: string
          url?: string | null
          validity_months?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "certificates_cert_type_id_fkey"
            columns: ["cert_type_id"]
            isOneToOne: false
            referencedRelation: "cert_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "certificates_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: true
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "certificates_proposed_by_fkey"
            columns: ["proposed_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "certificates_proposed_by_fkey"
            columns: ["proposed_by"]
            isOneToOne: false
            referencedRelation: "v_member_profiles"
            referencedColumns: ["member_id"]
          },
          {
            foreignKeyName: "certificates_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "providers"
            referencedColumns: ["id"]
          },
        ]
      }
      courses: {
        Row: {
          catalogue_status: string
          cost: number | null
          cost_currency: string | null
          created_at: string
          est_hours: number | null
          id: string
          name: string
          prepares_for_id: string | null
          proposed_by: string | null
          proposed_provider: string | null
          provider_id: string | null
          refund_conditions: string | null
          refundable: boolean
          reviewed_at: string | null
          reviewed_by: string | null
          updated_at: string
          url: string | null
        }
        Insert: {
          catalogue_status?: string
          cost?: number | null
          cost_currency?: string | null
          created_at?: string
          est_hours?: number | null
          id?: string
          name: string
          prepares_for_id?: string | null
          proposed_by?: string | null
          proposed_provider?: string | null
          provider_id?: string | null
          refund_conditions?: string | null
          refundable?: boolean
          reviewed_at?: string | null
          reviewed_by?: string | null
          updated_at?: string
          url?: string | null
        }
        Update: {
          catalogue_status?: string
          cost?: number | null
          cost_currency?: string | null
          created_at?: string
          est_hours?: number | null
          id?: string
          name?: string
          prepares_for_id?: string | null
          proposed_by?: string | null
          proposed_provider?: string | null
          provider_id?: string | null
          refund_conditions?: string | null
          refundable?: boolean
          reviewed_at?: string | null
          reviewed_by?: string | null
          updated_at?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "courses_prepares_for_id_fkey"
            columns: ["prepares_for_id"]
            isOneToOne: false
            referencedRelation: "certificates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "courses_proposed_by_fkey"
            columns: ["proposed_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "courses_proposed_by_fkey"
            columns: ["proposed_by"]
            isOneToOne: false
            referencedRelation: "v_member_profiles"
            referencedColumns: ["member_id"]
          },
          {
            foreignKeyName: "courses_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "providers"
            referencedColumns: ["id"]
          },
        ]
      }
      dcs: {
        Row: {
          created_at: string
          id: string
          name: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      import_batches: {
        Row: {
          committed_at: string | null
          created_at: string
          created_by: string | null
          expected_rows: number
          file_name: string
          id: string
          notes: Json
          sheet_name: string | null
          status: Database["public"]["Enums"]["import_batch_status"]
          summary: Json | null
          updated_at: string
        }
        Insert: {
          committed_at?: string | null
          created_at?: string
          created_by?: string | null
          expected_rows: number
          file_name: string
          id?: string
          notes?: Json
          sheet_name?: string | null
          status?: Database["public"]["Enums"]["import_batch_status"]
          summary?: Json | null
          updated_at?: string
        }
        Update: {
          committed_at?: string | null
          created_at?: string
          created_by?: string | null
          expected_rows?: number
          file_name?: string
          id?: string
          notes?: Json
          sheet_name?: string | null
          status?: Database["public"]["Enums"]["import_batch_status"]
          summary?: Json | null
          updated_at?: string
        }
        Relationships: []
      }
      import_rows: {
        Row: {
          action: Database["public"]["Enums"]["import_action"]
          batch_id: string
          errors: Json
          id: string
          normalized: Json | null
          raw: Json
          row_no: number
          warnings: Json
        }
        Insert: {
          action: Database["public"]["Enums"]["import_action"]
          batch_id: string
          errors?: Json
          id?: string
          normalized?: Json | null
          raw: Json
          row_no: number
          warnings?: Json
        }
        Update: {
          action?: Database["public"]["Enums"]["import_action"]
          batch_id?: string
          errors?: Json
          id?: string
          normalized?: Json | null
          raw?: Json
          row_no?: number
          warnings?: Json
        }
        Relationships: [
          {
            foreignKeyName: "import_rows_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "import_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      learning_items: {
        Row: {
          course_id: string | null
          created_at: string
          created_by: string | null
          finished_date: string | null
          id: string
          member_id: string
          notes: string | null
          planned_date: string | null
          progress: number
          progress_updated_at: string | null
          status: Database["public"]["Enums"]["record_status"]
          target_certificate_id: string | null
          updated_at: string
        }
        Insert: {
          course_id?: string | null
          created_at?: string
          created_by?: string | null
          finished_date?: string | null
          id?: string
          member_id: string
          notes?: string | null
          planned_date?: string | null
          progress?: number
          progress_updated_at?: string | null
          status?: Database["public"]["Enums"]["record_status"]
          target_certificate_id?: string | null
          updated_at?: string
        }
        Update: {
          course_id?: string | null
          created_at?: string
          created_by?: string | null
          finished_date?: string | null
          id?: string
          member_id?: string
          notes?: string | null
          planned_date?: string | null
          progress?: number
          progress_updated_at?: string | null
          status?: Database["public"]["Enums"]["record_status"]
          target_certificate_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "learning_items_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "learning_items_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "learning_items_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "v_member_profiles"
            referencedColumns: ["member_id"]
          },
          {
            foreignKeyName: "learning_items_target_certificate_id_fkey"
            columns: ["target_certificate_id"]
            isOneToOne: false
            referencedRelation: "certificates"
            referencedColumns: ["id"]
          },
        ]
      }
      manager_scopes: {
        Row: {
          created_at: string
          id: string
          program_id: string | null
          team_id: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          program_id?: string | null
          team_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          program_id?: string | null
          team_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "manager_scopes_program_id_fkey"
            columns: ["program_id"]
            isOneToOne: false
            referencedRelation: "programs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "manager_scopes_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      member_skills: {
        Row: {
          created_at: string
          current_level: number
          evidence_note: string | null
          evidence_path: string | null
          evidence_url: string | null
          id: string
          last_evaluated_at: string
          manager_endorsement_requested: boolean
          member_id: string
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          skill_id: string
          updated_at: string
          verification_status: string
          years_of_experience: number
        }
        Insert: {
          created_at?: string
          current_level?: number
          evidence_note?: string | null
          evidence_path?: string | null
          evidence_url?: string | null
          id?: string
          last_evaluated_at?: string
          manager_endorsement_requested?: boolean
          member_id: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          skill_id: string
          updated_at?: string
          verification_status?: string
          years_of_experience?: number
        }
        Update: {
          created_at?: string
          current_level?: number
          evidence_note?: string | null
          evidence_path?: string | null
          evidence_url?: string | null
          id?: string
          last_evaluated_at?: string
          manager_endorsement_requested?: boolean
          member_id?: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          skill_id?: string
          updated_at?: string
          verification_status?: string
          years_of_experience?: number
        }
        Relationships: [
          {
            foreignKeyName: "member_skills_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "member_skills_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "v_member_profiles"
            referencedColumns: ["member_id"]
          },
          {
            foreignKeyName: "member_skills_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "member_skills_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "v_member_profiles"
            referencedColumns: ["member_id"]
          },
          {
            foreignKeyName: "member_skills_skill_id_fkey"
            columns: ["skill_id"]
            isOneToOne: false
            referencedRelation: "skills"
            referencedColumns: ["id"]
          },
        ]
      }
      members: {
        Row: {
          career_role_id: string | null
          career_start: string | null
          code: string
          created_at: string
          email: string
          full_name: string
          id: string
          is_active: boolean
          team_id: string | null
          updated_at: string
        }
        Insert: {
          career_role_id?: string | null
          career_start?: string | null
          code?: string
          created_at?: string
          email: string
          full_name: string
          id?: string
          is_active?: boolean
          team_id?: string | null
          updated_at?: string
        }
        Update: {
          career_role_id?: string | null
          career_start?: string | null
          code?: string
          created_at?: string
          email?: string
          full_name?: string
          id?: string
          is_active?: boolean
          team_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "members_career_role_id_fkey"
            columns: ["career_role_id"]
            isOneToOne: false
            referencedRelation: "career_roles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "members_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_log: {
        Row: {
          attempts: number
          claimed_at: string
          created_at: string
          error: string | null
          id: string
          kind: string
          period: string
          provider_message_id: string | null
          recipient_email: string
          sent_at: string | null
          status: string
        }
        Insert: {
          attempts?: number
          claimed_at?: string
          created_at?: string
          error?: string | null
          id?: string
          kind: string
          period: string
          provider_message_id?: string | null
          recipient_email: string
          sent_at?: string | null
          status?: string
        }
        Update: {
          attempts?: number
          claimed_at?: string
          created_at?: string
          error?: string | null
          id?: string
          kind?: string
          period?: string
          provider_message_id?: string | null
          recipient_email?: string
          sent_at?: string | null
          status?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          member_id: string | null
          onboarding_completed_at: string | null
          role: Database["public"]["Enums"]["user_role"]
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          member_id?: string | null
          onboarding_completed_at?: string | null
          role?: Database["public"]["Enums"]["user_role"]
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          member_id?: string | null
          onboarding_completed_at?: string | null
          role?: Database["public"]["Enums"]["user_role"]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: true
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: true
            referencedRelation: "v_member_profiles"
            referencedColumns: ["member_id"]
          },
        ]
      }
      programs: {
        Row: {
          created_at: string
          dc_id: string
          id: string
          name: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          dc_id: string
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          dc_id?: string
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "programs_dc_id_fkey"
            columns: ["dc_id"]
            isOneToOne: false
            referencedRelation: "dcs"
            referencedColumns: ["id"]
          },
        ]
      }
      providers: {
        Row: {
          created_at: string
          id: string
          name: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      skill_certificate_links: {
        Row: {
          certificate_id: string
          created_at: string
          id: string
          proves_level: number
          skill_id: string
        }
        Insert: {
          certificate_id: string
          created_at?: string
          id?: string
          proves_level?: number
          skill_id: string
        }
        Update: {
          certificate_id?: string
          created_at?: string
          id?: string
          proves_level?: number
          skill_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "skill_certificate_links_certificate_id_fkey"
            columns: ["certificate_id"]
            isOneToOne: false
            referencedRelation: "certificates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "skill_certificate_links_skill_id_fkey"
            columns: ["skill_id"]
            isOneToOne: false
            referencedRelation: "skills"
            referencedColumns: ["id"]
          },
        ]
      }
      skill_domains: {
        Row: {
          created_at: string
          id: string
          name: string
          slug: string
          sort_order: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          slug: string
          sort_order: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          slug?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      skills: {
        Row: {
          benchmark_level: number
          code: string
          created_at: string
          description: string
          domain_id: string
          id: string
          name: string
          sort_order: number
          updated_at: string
        }
        Insert: {
          benchmark_level?: number
          code: string
          created_at?: string
          description: string
          domain_id: string
          id?: string
          name: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          benchmark_level?: number
          code?: string
          created_at?: string
          description?: string
          domain_id?: string
          id?: string
          name?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "skills_domain_id_fkey"
            columns: ["domain_id"]
            isOneToOne: false
            referencedRelation: "skill_domains"
            referencedColumns: ["id"]
          },
        ]
      }
      team_managers: {
        Row: {
          team_id: string
          user_id: string
        }
        Insert: {
          team_id: string
          user_id: string
        }
        Update: {
          team_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "team_managers_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      teams: {
        Row: {
          created_at: string
          id: string
          name: string
          program_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          program_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          program_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "teams_program_id_fkey"
            columns: ["program_id"]
            isOneToOne: false
            referencedRelation: "programs"
            referencedColumns: ["id"]
          },
        ]
      }
      training_records: {
        Row: {
          approval: Database["public"]["Enums"]["approval_state"] | null
          approval_note: string | null
          certificate_id: string
          certificate_url: string | null
          course_id: string | null
          created_at: string
          created_by: string | null
          evidence_path: string | null
          id: string
          issued_date: string | null
          member_id: string
          notes: string | null
          planned_exam_date: string | null
          progress: number
          progress_updated_at: string
          refund_status: Database["public"]["Enums"]["refund_status"]
          reviewed_at: string | null
          reviewed_by: string | null
          status: Database["public"]["Enums"]["record_status"]
          updated_at: string
          via_company: boolean
        }
        Insert: {
          approval?: Database["public"]["Enums"]["approval_state"] | null
          approval_note?: string | null
          certificate_id: string
          certificate_url?: string | null
          course_id?: string | null
          created_at?: string
          created_by?: string | null
          evidence_path?: string | null
          id?: string
          issued_date?: string | null
          member_id: string
          notes?: string | null
          planned_exam_date?: string | null
          progress?: number
          progress_updated_at?: string
          refund_status?: Database["public"]["Enums"]["refund_status"]
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["record_status"]
          updated_at?: string
          via_company?: boolean
        }
        Update: {
          approval?: Database["public"]["Enums"]["approval_state"] | null
          approval_note?: string | null
          certificate_id?: string
          certificate_url?: string | null
          course_id?: string | null
          created_at?: string
          created_by?: string | null
          evidence_path?: string | null
          id?: string
          issued_date?: string | null
          member_id?: string
          notes?: string | null
          planned_exam_date?: string | null
          progress?: number
          progress_updated_at?: string
          refund_status?: Database["public"]["Enums"]["refund_status"]
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["record_status"]
          updated_at?: string
          via_company?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "training_records_certificate_id_fkey"
            columns: ["certificate_id"]
            isOneToOne: false
            referencedRelation: "certificates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_records_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_records_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_records_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "v_member_profiles"
            referencedColumns: ["member_id"]
          },
        ]
      }
    }
    Views: {
      v_data_quality_issues: {
        Row: {
          certificate_id: string | null
          certificate_name: string | null
          days: number | null
          issue_type: string | null
          member_code: string | null
          member_id: string | null
          member_name: string | null
          record_id: string | null
          severity: string | null
          since: string | null
          subject_id: string | null
          team_id: string | null
          team_name: string | null
        }
        Relationships: []
      }
      v_learning_items: {
        Row: {
          course_catalogue_status: string | null
          course_id: string | null
          course_name: string | null
          created_at: string | null
          created_by: string | null
          finished_date: string | null
          id: string | null
          is_self_study: boolean | null
          member_code: string | null
          member_email: string | null
          member_id: string | null
          member_name: string | null
          notes: string | null
          planned_date: string | null
          progress: number | null
          progress_updated_at: string | null
          provider_name: string | null
          status: Database["public"]["Enums"]["record_status"] | null
          target_certificate_id: string | null
          target_certificate_name: string | null
          team_id: string | null
          team_name: string | null
          updated_at: string | null
        }
        Relationships: [
          {
            foreignKeyName: "learning_items_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "learning_items_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "learning_items_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "v_member_profiles"
            referencedColumns: ["member_id"]
          },
          {
            foreignKeyName: "learning_items_target_certificate_id_fkey"
            columns: ["target_certificate_id"]
            isOneToOne: false
            referencedRelation: "certificates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "members_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      v_member_profiles: {
        Row: {
          career_role_id: string | null
          career_role_name: string | null
          career_start: string | null
          member_id: string | null
          yoe_years: number | null
        }
        Relationships: [
          {
            foreignKeyName: "members_career_role_id_fkey"
            columns: ["career_role_id"]
            isOneToOne: false
            referencedRelation: "career_roles"
            referencedColumns: ["id"]
          },
        ]
      }
      v_training_records: {
        Row: {
          approval: Database["public"]["Enums"]["approval_state"] | null
          approval_note: string | null
          cert_type_id: string | null
          cert_type_name: string | null
          certificate_catalogue_status: string | null
          certificate_id: string | null
          certificate_kind:
            | Database["public"]["Enums"]["certificate_kind"]
            | null
          certificate_name: string | null
          certificate_url: string | null
          cost: number | null
          cost_currency: string | null
          course_id: string | null
          course_name: string | null
          created_at: string | null
          created_by: string | null
          days_to_expiry: number | null
          est_hours: number | null
          evidence_path: string | null
          expiry_date: string | null
          expiry_status: string | null
          id: string | null
          issued_date: string | null
          member_code: string | null
          member_email: string | null
          member_id: string | null
          member_name: string | null
          notes: string | null
          planned_exam_date: string | null
          progress: number | null
          progress_updated_at: string | null
          provider_id: string | null
          provider_name: string | null
          refund_status: Database["public"]["Enums"]["refund_status"] | null
          renewed: boolean | null
          status: Database["public"]["Enums"]["record_status"] | null
          team_id: string | null
          team_name: string | null
          updated_at: string | null
          validity_months: number | null
          via_company: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "certificates_cert_type_id_fkey"
            columns: ["cert_type_id"]
            isOneToOne: false
            referencedRelation: "cert_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "certificates_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "providers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "members_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_records_certificate_id_fkey"
            columns: ["certificate_id"]
            isOneToOne: false
            referencedRelation: "certificates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_records_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_records_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_records_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "v_member_profiles"
            referencedColumns: ["member_id"]
          },
        ]
      }
    }
    Functions: {
      app_role: {
        Args: never
        Returns: Database["public"]["Enums"]["user_role"]
      }
      approve_certificate: { Args: { p_id: string }; Returns: undefined }
      approve_course: {
        Args: { p_grants_completion: boolean; p_id: string }
        Returns: undefined
      }
      can_access_evidence: { Args: { object_name: string }; Returns: boolean }
      claim_ai_call: {
        Args: { p_feature: string; p_member_code: string }
        Returns: {
          refusal: string
          usage_id: string
        }[]
      }
      claim_notification: {
        Args: { p_email: string; p_kind: string; p_period: string }
        Returns: {
          claimed: boolean
          log_attempts: number
          log_id: string
          log_status: string
        }[]
      }
      commit_import: { Args: { p_batch_id: string }; Returns: Json }
      complete_onboarding: { Args: never; Returns: undefined }
      copy_courses_to_certificates: { Args: never; Returns: undefined }
      counted_approval: {
        Args: { r: Database["public"]["Tables"]["training_records"]["Row"] }
        Returns: Database["public"]["Enums"]["approval_state"]
      }
      dashboard_breakdown: {
        Args: { p_dimension: string; p_limit?: number }
        Returns: {
          done: number
          expired: number
          group_key: string
          group_label: string
          headcount: number
          in_progress: number
          not_started: number
          people: number
          records: number
          valid: number
        }[]
      }
      dashboard_kpis: {
        Args: never
        Returns: {
          active_certs: number
          completion_done_records: number
          completion_in_progress_records: number
          done_records: number
          expired_certs: number
          expiring_60_certs: number
          expiring_soon_certs: number
          in_progress_records: number
          no_expiry_certs: number
          not_started_records: number
          total_members: number
          total_records: number
          waiting_records: number
        }[]
      }
      dashboard_ranking: {
        Args: never
        Returns: {
          done_certs: number
          full_name: string
          in_progress: number
          member_code: string
          member_id: string
          rank: number
          team_name: string
          valid_certs: number
        }[]
      }
      expiry_status: {
        Args: { p_issued: string; p_today: string; p_validity_months: number }
        Returns: string
      }
      finish_ai_call: {
        Args: {
          p_cost: number
          p_id: string
          p_input: number
          p_outcome: string
          p_output: number
        }
        Returns: undefined
      }
      format_member_code: { Args: { n: number }; Returns: string }
      get_ai_feature: {
        Args: { p_feature: string }
        Returns: {
          calls_today: number
          daily_limit: number
          enabled: boolean
        }[]
      }
      is_renewed: {
        Args: { r: Database["public"]["Tables"]["training_records"]["Row"] }
        Returns: boolean
      }
      managed_member_ids: { Args: never; Returns: string[] }
      managed_team_ids: { Args: never; Returns: string[] }
      move_career_role: {
        Args: { p_direction: string; p_id: string }
        Returns: undefined
      }
      move_open_records_to_learning: { Args: never; Returns: number }
      my_member_id: { Args: never; Returns: string }
      next_member_code: { Args: never; Returns: string }
      normalize_catalog_text: { Args: { p_text: string }; Returns: string }
      notification_staff: {
        Args: never
        Returns: {
          email: string
          member_id: string
          role: Database["public"]["Enums"]["user_role"]
          team_ids: string[]
          user_id: string
        }[]
      }
      reject_certificate: { Args: { p_id: string }; Returns: undefined }
      reject_course: { Args: { p_id: string }; Returns: undefined }
      set_ai_feature: {
        Args: { p_daily_limit: number; p_enabled: boolean; p_feature: string }
        Returns: undefined
      }
      set_my_career_start: { Args: { p_start: string }; Returns: undefined }
      set_my_full_name: { Args: { p_name: string }; Returns: undefined }
      vn_today: { Args: never; Returns: string }
      yoe_years: { Args: { p_start: string; p_today: string }; Returns: number }
    }
    Enums: {
      approval_state: "waiting" | "approved" | "returned"
      certificate_kind: "exam" | "completion"
      import_action: "create" | "update" | "skip"
      import_batch_status: "parsed" | "committed" | "discarded"
      record_status: "not_started" | "in_progress" | "done"
      refund_status: "n_a" | "pending" | "approved" | "rejected" | "paid"
      user_role: "admin" | "manager" | "member"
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
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      approval_state: ["waiting", "approved", "returned"],
      certificate_kind: ["exam", "completion"],
      import_action: ["create", "update", "skip"],
      import_batch_status: ["parsed", "committed", "discarded"],
      record_status: ["not_started", "in_progress", "done"],
      refund_status: ["n_a", "pending", "approved", "rejected", "paid"],
      user_role: ["admin", "manager", "member"],
    },
  },
} as const

