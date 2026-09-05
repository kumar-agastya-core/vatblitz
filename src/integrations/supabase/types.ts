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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      admin_preferences: {
        Row: {
          anthropic_api_key_encrypted: string | null
          anthropic_key_last_verified_at: string | null
          anthropic_key_last_verify_error: string | null
          anthropic_key_last_verify_status: string | null
          exception_age_threshold_days: number
          id: string
          notify_on_exceptions: boolean
          singleton: boolean
          updated_at: string
        }
        Insert: {
          anthropic_api_key_encrypted?: string | null
          anthropic_key_last_verified_at?: string | null
          anthropic_key_last_verify_error?: string | null
          anthropic_key_last_verify_status?: string | null
          exception_age_threshold_days?: number
          id?: string
          notify_on_exceptions?: boolean
          singleton?: boolean
          updated_at?: string
        }
        Update: {
          anthropic_api_key_encrypted?: string | null
          anthropic_key_last_verified_at?: string | null
          anthropic_key_last_verify_error?: string | null
          anthropic_key_last_verify_status?: string | null
          exception_age_threshold_days?: number
          id?: string
          notify_on_exceptions?: boolean
          singleton?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      ai_model_pricing: {
        Row: {
          created_at: string
          input_usd_per_million: number
          model: string
          output_usd_per_million: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          input_usd_per_million?: number
          model: string
          output_usd_per_million?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          input_usd_per_million?: number
          model?: string
          output_usd_per_million?: number
          updated_at?: string
        }
        Relationships: []
      }
      audit_log: {
        Row: {
          action: string
          actor: string
          client_id: string | null
          created_at: string
          detail_json: Json | null
          id: string
        }
        Insert: {
          action: string
          actor: string
          client_id?: string | null
          created_at?: string
          detail_json?: Json | null
          id?: string
        }
        Update: {
          action?: string
          actor?: string
          client_id?: string | null
          created_at?: string
          detail_json?: Json | null
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_profile: {
        Row: {
          bic: string | null
          city: string | null
          company_name: string | null
          created_at: string
          iban: string | null
          id: string
          kleinunternehmer: boolean
          legal_form: string | null
          own_vat_id: string | null
          singleton: boolean
          steuernummer: string | null
          street: string | null
          updated_at: string
          zip: string | null
        }
        Insert: {
          bic?: string | null
          city?: string | null
          company_name?: string | null
          created_at?: string
          iban?: string | null
          id?: string
          kleinunternehmer?: boolean
          legal_form?: string | null
          own_vat_id?: string | null
          singleton?: boolean
          steuernummer?: string | null
          street?: string | null
          updated_at?: string
          zip?: string | null
        }
        Update: {
          bic?: string | null
          city?: string | null
          company_name?: string | null
          created_at?: string
          iban?: string | null
          id?: string
          kleinunternehmer?: boolean
          legal_form?: string | null
          own_vat_id?: string | null
          singleton?: boolean
          steuernummer?: string | null
          street?: string | null
          updated_at?: string
          zip?: string | null
        }
        Relationships: []
      }
      business_type_templates: {
        Row: {
          business_type: string
          category_ids: string[]
          label: string
        }
        Insert: {
          business_type: string
          category_ids?: string[]
          label: string
        }
        Update: {
          business_type?: string
          category_ids?: string[]
          label?: string
        }
        Relationships: []
      }
      client_lexware_credentials: {
        Row: {
          client_id: string
          id: string
          last_verified_at: string | null
          last_verify_error: string | null
          last_verify_status: Database["public"]["Enums"]["verify_status"]
          lexware_api_key_encrypted: string
        }
        Insert: {
          client_id: string
          id?: string
          last_verified_at?: string | null
          last_verify_error?: string | null
          last_verify_status?: Database["public"]["Enums"]["verify_status"]
          lexware_api_key_encrypted: string
        }
        Update: {
          client_id?: string
          id?: string
          last_verified_at?: string | null
          last_verify_error?: string | null
          last_verify_status?: Database["public"]["Enums"]["verify_status"]
          lexware_api_key_encrypted?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_lexware_credentials_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: true
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      client_notes: {
        Row: {
          author: string
          body: string
          client_id: string
          created_at: string
          id: string
        }
        Insert: {
          author: string
          body: string
          client_id: string
          created_at?: string
          id?: string
        }
        Update: {
          author?: string
          body?: string
          client_id?: string
          created_at?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_notes_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      client_profiles: {
        Row: {
          client_id: string
          enabled_category_ids: string[]
          id: string
          updated_at: string
        }
        Insert: {
          client_id: string
          enabled_category_ids?: string[]
          id?: string
          updated_at?: string
        }
        Update: {
          client_id?: string
          enabled_category_ids?: string[]
          id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_profiles_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: true
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      clients: {
        Row: {
          archived_at: string | null
          automation_schedule: string
          billing_email: string | null
          business_type: string | null
          city: string | null
          claude_model: string | null
          contact_email: string | null
          contact_name: string | null
          contact_phone: string | null
          created_at: string
          dauerfristverlaengerung: boolean
          engagement_started_at: string | null
          filing_frequency: string | null
          id: string
          last_filing_at: string | null
          legal_form: string | null
          monthly_fee: number | null
          name: string
          next_vat_deadline: string | null
          own_ibans: string[]
          own_vat_id: string | null
          status: Database["public"]["Enums"]["client_status"]
          steuerberater_email: string | null
          steuerberater_name: string | null
          steuernummer: string | null
          street: string | null
          updated_at: string
          zip: string | null
          zu_pruefen_category_id: string | null
        }
        Insert: {
          archived_at?: string | null
          automation_schedule?: string
          billing_email?: string | null
          business_type?: string | null
          city?: string | null
          claude_model?: string | null
          contact_email?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          created_at?: string
          dauerfristverlaengerung?: boolean
          engagement_started_at?: string | null
          filing_frequency?: string | null
          id?: string
          last_filing_at?: string | null
          legal_form?: string | null
          monthly_fee?: number | null
          name: string
          next_vat_deadline?: string | null
          own_ibans?: string[]
          own_vat_id?: string | null
          status?: Database["public"]["Enums"]["client_status"]
          steuerberater_email?: string | null
          steuerberater_name?: string | null
          steuernummer?: string | null
          street?: string | null
          updated_at?: string
          zip?: string | null
          zu_pruefen_category_id?: string | null
        }
        Update: {
          archived_at?: string | null
          automation_schedule?: string
          billing_email?: string | null
          business_type?: string | null
          city?: string | null
          claude_model?: string | null
          contact_email?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          created_at?: string
          dauerfristverlaengerung?: boolean
          engagement_started_at?: string | null
          filing_frequency?: string | null
          id?: string
          last_filing_at?: string | null
          legal_form?: string | null
          monthly_fee?: number | null
          name?: string
          next_vat_deadline?: string | null
          own_ibans?: string[]
          own_vat_id?: string | null
          status?: Database["public"]["Enums"]["client_status"]
          steuerberater_email?: string | null
          steuerberater_name?: string | null
          steuernummer?: string | null
          street?: string | null
          updated_at?: string
          zip?: string | null
          zu_pruefen_category_id?: string | null
        }
        Relationships: []
      }
      contacts: {
        Row: {
          city: string | null
          client_id: string
          country_code: string | null
          email: string | null
          iban: string | null
          id: string
          last_synced_at: string | null
          name: string
          phone: string | null
          role_customer: boolean
          role_vendor: boolean
          source: Database["public"]["Enums"]["contact_source"]
          street: string | null
          tax_number: string | null
          vat_id: string | null
          zip: string | null
        }
        Insert: {
          city?: string | null
          client_id: string
          country_code?: string | null
          email?: string | null
          iban?: string | null
          id: string
          last_synced_at?: string | null
          name: string
          phone?: string | null
          role_customer?: boolean
          role_vendor?: boolean
          source?: Database["public"]["Enums"]["contact_source"]
          street?: string | null
          tax_number?: string | null
          vat_id?: string | null
          zip?: string | null
        }
        Update: {
          city?: string | null
          client_id?: string
          country_code?: string | null
          email?: string | null
          iban?: string | null
          id?: string
          last_synced_at?: string | null
          name?: string
          phone?: string | null
          role_customer?: boolean
          role_vendor?: boolean
          source?: Database["public"]["Enums"]["contact_source"]
          street?: string | null
          tax_number?: string | null
          vat_id?: string | null
          zip?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contacts_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      exceptions: {
        Row: {
          client_id: string
          created_at: string
          id: string
          reference_id: string | null
          resolved_at: string | null
          resolved_by_note: string | null
          summary: string
          type: Database["public"]["Enums"]["exception_type"]
        }
        Insert: {
          client_id: string
          created_at?: string
          id?: string
          reference_id?: string | null
          resolved_at?: string | null
          resolved_by_note?: string | null
          summary: string
          type: Database["public"]["Enums"]["exception_type"]
        }
        Update: {
          client_id?: string
          created_at?: string
          id?: string
          reference_id?: string | null
          resolved_at?: string | null
          resolved_by_note?: string | null
          summary?: string
          type?: Database["public"]["Enums"]["exception_type"]
        }
        Relationships: [
          {
            foreignKeyName: "exceptions_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      invoices: {
        Row: {
          amount: number
          client_id: string
          created_at: string
          id: string
          invoice_number: string
          paid_at: string | null
          pdf_storage_path: string | null
          period_end: string
          period_start: string
          sent_at: string | null
          status: Database["public"]["Enums"]["invoice_status"]
        }
        Insert: {
          amount: number
          client_id: string
          created_at?: string
          id?: string
          invoice_number: string
          paid_at?: string | null
          pdf_storage_path?: string | null
          period_end: string
          period_start: string
          sent_at?: string | null
          status?: Database["public"]["Enums"]["invoice_status"]
        }
        Update: {
          amount?: number
          client_id?: string
          created_at?: string
          id?: string
          invoice_number?: string
          paid_at?: string | null
          pdf_storage_path?: string | null
          period_end?: string
          period_start?: string
          sent_at?: string | null
          status?: Database["public"]["Enums"]["invoice_status"]
        }
        Relationships: [
          {
            foreignKeyName: "invoices_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      pending_contacts: {
        Row: {
          client_id: string
          first_seen_at: string
          id: string
          invoice_count_waiting: number
          resolved_contact_id: string | null
          resolved_vat_id: string | null
          status: Database["public"]["Enums"]["pending_contact_status"]
          vendor_name_extracted: string
        }
        Insert: {
          client_id: string
          first_seen_at?: string
          id?: string
          invoice_count_waiting?: number
          resolved_contact_id?: string | null
          resolved_vat_id?: string | null
          status?: Database["public"]["Enums"]["pending_contact_status"]
          vendor_name_extracted: string
        }
        Update: {
          client_id?: string
          first_seen_at?: string
          id?: string
          invoice_count_waiting?: number
          resolved_contact_id?: string | null
          resolved_vat_id?: string | null
          status?: Database["public"]["Enums"]["pending_contact_status"]
          vendor_name_extracted?: string
        }
        Relationships: [
          {
            foreignKeyName: "pending_contacts_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      pipeline_run_logs: {
        Row: {
          client_id: string
          created_at: string
          detail: Json | null
          id: string
          level: string
          message: string
          run_id: string
          seq: number
          step: string | null
          voucher_id: string | null
        }
        Insert: {
          client_id: string
          created_at?: string
          detail?: Json | null
          id?: string
          level?: string
          message: string
          run_id: string
          seq: number
          step?: string | null
          voucher_id?: string | null
        }
        Update: {
          client_id?: string
          created_at?: string
          detail?: Json | null
          id?: string
          level?: string
          message?: string
          run_id?: string
          seq?: number
          step?: string | null
          voucher_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pipeline_run_logs_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pipeline_run_logs_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "pipeline_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      pipeline_runs: {
        Row: {
          client_id: string
          finished_at: string | null
          id: string
          pdfs_booked: number
          pdfs_failed: number
          pdfs_found: number
          pdfs_skipped: number
          started_at: string
          status: Database["public"]["Enums"]["run_status"]
          tokens_input_total: number
          tokens_output_total: number
          tokens_used_total: number
        }
        Insert: {
          client_id: string
          finished_at?: string | null
          id?: string
          pdfs_booked?: number
          pdfs_failed?: number
          pdfs_found?: number
          pdfs_skipped?: number
          started_at?: string
          status?: Database["public"]["Enums"]["run_status"]
          tokens_input_total?: number
          tokens_output_total?: number
          tokens_used_total?: number
        }
        Update: {
          client_id?: string
          finished_at?: string | null
          id?: string
          pdfs_booked?: number
          pdfs_failed?: number
          pdfs_found?: number
          pdfs_skipped?: number
          started_at?: string
          status?: Database["public"]["Enums"]["run_status"]
          tokens_input_total?: number
          tokens_output_total?: number
          tokens_used_total?: number
        }
        Relationships: [
          {
            foreignKeyName: "pipeline_runs_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      posting_categories: {
        Row: {
          contact_required: boolean
          group_name: string
          id: string
          last_synced_at: string | null
          name: string
          split_allowed: boolean
          type: Database["public"]["Enums"]["posting_category_type"]
        }
        Insert: {
          contact_required?: boolean
          group_name?: string
          id: string
          last_synced_at?: string | null
          name: string
          split_allowed?: boolean
          type?: Database["public"]["Enums"]["posting_category_type"]
        }
        Update: {
          contact_required?: boolean
          group_name?: string
          id?: string
          last_synced_at?: string | null
          name?: string
          split_allowed?: boolean
          type?: Database["public"]["Enums"]["posting_category_type"]
        }
        Relationships: []
      }
      run_items: {
        Row: {
          category_id: string | null
          category_name: string | null
          classification_tier:
            | Database["public"]["Enums"]["classification_tier"]
            | null
          client_id: string
          created_at: string
          error_detail: string | null
          id: string
          input_tokens: number
          model_used: string | null
          outcome: Database["public"]["Enums"]["run_item_outcome"]
          output_tokens: number
          pdf_url: string | null
          run_id: string
          tax_type: string | null
          tokens_used: number
          total_gross: number | null
          vendor_name_extracted: string | null
          voucher_id: string | null
        }
        Insert: {
          category_id?: string | null
          category_name?: string | null
          classification_tier?:
            | Database["public"]["Enums"]["classification_tier"]
            | null
          client_id: string
          created_at?: string
          error_detail?: string | null
          id?: string
          input_tokens?: number
          model_used?: string | null
          outcome?: Database["public"]["Enums"]["run_item_outcome"]
          output_tokens?: number
          pdf_url?: string | null
          run_id: string
          tax_type?: string | null
          tokens_used?: number
          total_gross?: number | null
          vendor_name_extracted?: string | null
          voucher_id?: string | null
        }
        Update: {
          category_id?: string | null
          category_name?: string | null
          classification_tier?:
            | Database["public"]["Enums"]["classification_tier"]
            | null
          client_id?: string
          created_at?: string
          error_detail?: string | null
          id?: string
          input_tokens?: number
          model_used?: string | null
          outcome?: Database["public"]["Enums"]["run_item_outcome"]
          output_tokens?: number
          pdf_url?: string | null
          run_id?: string
          tax_type?: string | null
          tokens_used?: number
          total_gross?: number | null
          vendor_name_extracted?: string | null
          voucher_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "run_items_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "run_items_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "pipeline_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["staff_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["staff_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["staff_role"]
          user_id?: string
        }
        Relationships: []
      }
      vendor_rules: {
        Row: {
          client_id: string | null
          created_at: string
          id: string
          rule_text: string
          updated_at: string
          vendor_match: string
        }
        Insert: {
          client_id?: string | null
          created_at?: string
          id?: string
          rule_text: string
          updated_at?: string
          vendor_match: string
        }
        Update: {
          client_id?: string | null
          created_at?: string
          id?: string
          rule_text?: string
          updated_at?: string
          vendor_match?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_rules_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      can_see_client: { Args: { _client_id: string }; Returns: boolean }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["staff_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_staff: { Args: never; Returns: boolean }
      next_invoice_number: { Args: never; Returns: string }
    }
    Enums: {
      classification_tier: "cache" | "filtered" | "wide"
      client_status: "onboarding" | "active" | "paused"
      contact_source: "synced_from_lexware" | "auto_created" | "manual"
      exception_type: "missing_vat_id" | "low_confidence" | "hard_failure"
      invoice_status: "draft" | "sent" | "paid"
      pending_contact_status: "waiting" | "resolved"
      posting_category_type: "income" | "outgo"
      run_item_outcome:
        | "booked"
        | "skipped_pending_contact"
        | "failed_math_check"
        | "failed_locked"
        | "failed_parse_error"
        | "failed_other"
      run_status: "running" | "completed" | "completed_with_errors" | "failed"
      staff_role: "owner" | "staff"
      verify_status: "ok" | "failed" | "never_tested"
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
    Enums: {
      classification_tier: ["cache", "filtered", "wide"],
      client_status: ["onboarding", "active", "paused"],
      contact_source: ["synced_from_lexware", "auto_created", "manual"],
      exception_type: ["missing_vat_id", "low_confidence", "hard_failure"],
      invoice_status: ["draft", "sent", "paid"],
      pending_contact_status: ["waiting", "resolved"],
      posting_category_type: ["income", "outgo"],
      run_item_outcome: [
        "booked",
        "skipped_pending_contact",
        "failed_math_check",
        "failed_locked",
        "failed_parse_error",
        "failed_other",
      ],
      run_status: ["running", "completed", "completed_with_errors", "failed"],
      staff_role: ["owner", "staff"],
      verify_status: ["ok", "failed", "never_tested"],
    },
  },
} as const
