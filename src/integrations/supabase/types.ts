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
    PostgrestVersion: "14.15"
  }
  public: {
    Tables: {
      admin_preferences: {
        Row: {
          anthropic_api_key_encrypted: string | null
          anthropic_key_last_verified_at: string | null
          anthropic_key_last_verify_error: string | null
          anthropic_key_last_verify_status: string | null
          default_claude_model: string | null
          default_gemini_model: string | null
          exception_age_threshold_days: number
          gemini_api_key_encrypted: string | null
          gemini_key_last_verified_at: string | null
          gemini_key_last_verify_error: string | null
          gemini_key_last_verify_status: string | null
          id: string
          notify_on_exceptions: boolean
          pricing_last_refresh_status: string | null
          pricing_last_refresh_summary: string | null
          pricing_last_refreshed_at: string | null
          singleton: boolean
          updated_at: string
        }
        Insert: {
          anthropic_api_key_encrypted?: string | null
          anthropic_key_last_verified_at?: string | null
          anthropic_key_last_verify_error?: string | null
          anthropic_key_last_verify_status?: string | null
          default_claude_model?: string | null
          default_gemini_model?: string | null
          exception_age_threshold_days?: number
          gemini_api_key_encrypted?: string | null
          gemini_key_last_verified_at?: string | null
          gemini_key_last_verify_error?: string | null
          gemini_key_last_verify_status?: string | null
          id?: string
          notify_on_exceptions?: boolean
          pricing_last_refresh_status?: string | null
          pricing_last_refresh_summary?: string | null
          pricing_last_refreshed_at?: string | null
          singleton?: boolean
          updated_at?: string
        }
        Update: {
          anthropic_api_key_encrypted?: string | null
          anthropic_key_last_verified_at?: string | null
          anthropic_key_last_verify_error?: string | null
          anthropic_key_last_verify_status?: string | null
          default_claude_model?: string | null
          default_gemini_model?: string | null
          exception_age_threshold_days?: number
          gemini_api_key_encrypted?: string | null
          gemini_key_last_verified_at?: string | null
          gemini_key_last_verify_error?: string | null
          gemini_key_last_verify_status?: string | null
          id?: string
          notify_on_exceptions?: boolean
          pricing_last_refresh_status?: string | null
          pricing_last_refresh_summary?: string | null
          pricing_last_refreshed_at?: string | null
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
      booking_patterns: {
        Row: {
          amount_cv: number | null
          amount_typical: number | null
          bill_kind: string
          category_group: string | null
          category_id: string
          client_id: string
          conflict_count: number
          contact_id: string
          created_at: string
          description_terms: string | null
          flags_seen: string[]
          hit_count: number
          id: string
          last_used_at: string
          source: string
          vat_treatment: string
        }
        Insert: {
          amount_cv?: number | null
          amount_typical?: number | null
          bill_kind?: string
          category_group?: string | null
          category_id: string
          client_id: string
          conflict_count?: number
          contact_id: string
          created_at?: string
          description_terms?: string | null
          flags_seen?: string[]
          hit_count?: number
          id?: string
          last_used_at?: string
          source?: string
          vat_treatment: string
        }
        Update: {
          amount_cv?: number | null
          amount_typical?: number | null
          bill_kind?: string
          category_group?: string | null
          category_id?: string
          client_id?: string
          conflict_count?: number
          contact_id?: string
          created_at?: string
          description_terms?: string | null
          flags_seen?: string[]
          hit_count?: number
          id?: string
          last_used_at?: string
          source?: string
          vat_treatment?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_patterns_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_patterns_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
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
      classification_corrections: {
        Row: {
          booked_category_id: string | null
          client_id: string
          corrected_category_id: string | null
          detected_at: string
          id: string
          run_item_id: string | null
        }
        Insert: {
          booked_category_id?: string | null
          client_id: string
          corrected_category_id?: string | null
          detected_at?: string
          id?: string
          run_item_id?: string | null
        }
        Update: {
          booked_category_id?: string | null
          client_id?: string
          corrected_category_id?: string | null
          detected_at?: string
          id?: string
          run_item_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "classification_corrections_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "classification_corrections_run_item_id_fkey"
            columns: ["run_item_id"]
            isOneToOne: false
            referencedRelation: "run_items"
            referencedColumns: ["id"]
          },
        ]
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
          next_run_at: string | null
          next_vat_deadline: string | null
          own_ibans: string[]
          own_name_norm: string | null
          own_vat_id: string | null
          status: Database["public"]["Enums"]["client_status"]
          steuerberater_email: string | null
          steuerberater_name: string | null
          steuernummer: string | null
          street: string | null
          supervised: boolean
          supervised_streak: number
          timezone: string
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
          next_run_at?: string | null
          next_vat_deadline?: string | null
          own_ibans?: string[]
          own_name_norm?: string | null
          own_vat_id?: string | null
          status?: Database["public"]["Enums"]["client_status"]
          steuerberater_email?: string | null
          steuerberater_name?: string | null
          steuernummer?: string | null
          street?: string | null
          supervised?: boolean
          supervised_streak?: number
          timezone?: string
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
          next_run_at?: string | null
          next_vat_deadline?: string | null
          own_ibans?: string[]
          own_name_norm?: string | null
          own_vat_id?: string | null
          status?: Database["public"]["Enums"]["client_status"]
          steuerberater_email?: string | null
          steuerberater_name?: string | null
          steuernummer?: string | null
          street?: string | null
          supervised?: boolean
          supervised_streak?: number
          timezone?: string
          updated_at?: string
          zip?: string | null
          zu_pruefen_category_id?: string | null
        }
        Relationships: []
      }
      contact_aliases: {
        Row: {
          alias_norm: string
          client_id: string
          contact_id: string
          created_at: string
          id: string
          source: string
        }
        Insert: {
          alias_norm: string
          client_id: string
          contact_id: string
          created_at?: string
          id?: string
          source?: string
        }
        Update: {
          alias_norm?: string
          client_id?: string
          contact_id?: string
          created_at?: string
          id?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_aliases_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_aliases_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_creation_requests: {
        Row: {
          client_id: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          dedupe_key: string
          extraction_ids: string[]
          id: string
          proposed_profile: Json
          resulting_contact_id: string | null
          status: string
          validation: Json
          voucher_ids: string[]
        }
        Insert: {
          client_id: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          dedupe_key: string
          extraction_ids?: string[]
          id?: string
          proposed_profile: Json
          resulting_contact_id?: string | null
          status?: string
          validation?: Json
          voucher_ids?: string[]
        }
        Update: {
          client_id?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          dedupe_key?: string
          extraction_ids?: string[]
          id?: string
          proposed_profile?: Json
          resulting_contact_id?: string | null
          status?: string
          validation?: Json
          voucher_ids?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "contact_creation_requests_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_enrichment_suggestions: {
        Row: {
          client_id: string
          contact_id: string
          created_at: string
          decided_at: string | null
          diff: Json
          evidence_count: number
          id: string
          source_voucher_ids: string[]
          status: string
          values_hash: string
        }
        Insert: {
          client_id: string
          contact_id: string
          created_at?: string
          decided_at?: string | null
          diff: Json
          evidence_count?: number
          id?: string
          source_voucher_ids?: string[]
          status?: string
          values_hash: string
        }
        Update: {
          client_id?: string
          contact_id?: string
          created_at?: string
          decided_at?: string | null
          diff?: Json
          evidence_count?: number
          id?: string
          source_voucher_ids?: string[]
          status?: string
          values_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_enrichment_suggestions_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_enrichment_suggestions_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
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
          name_norm: string | null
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
          name_norm?: string | null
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
          name_norm?: string | null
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
      identity_corrections: {
        Row: {
          alias_removed: string | null
          booked_contact_id: string | null
          client_id: string
          corrected_contact_id: string | null
          detected_at: string
          id: string
          run_item_id: string | null
        }
        Insert: {
          alias_removed?: string | null
          booked_contact_id?: string | null
          client_id: string
          corrected_contact_id?: string | null
          detected_at?: string
          id?: string
          run_item_id?: string | null
        }
        Update: {
          alias_removed?: string | null
          booked_contact_id?: string | null
          client_id?: string
          corrected_contact_id?: string | null
          detected_at?: string
          id?: string
          run_item_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "identity_corrections_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "identity_corrections_run_item_id_fkey"
            columns: ["run_item_id"]
            isOneToOne: false
            referencedRelation: "run_items"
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
      lexware_contacts: {
        Row: {
          client_id: string
          created_at: string
          email: string | null
          id: string
          name: string | null
          raw: Json | null
          synced_at: string
          type: string | null
          updated_at: string
        }
        Insert: {
          client_id: string
          created_at?: string
          email?: string | null
          id: string
          name?: string | null
          raw?: Json | null
          synced_at?: string
          type?: string | null
          updated_at?: string
        }
        Update: {
          client_id?: string
          created_at?: string
          email?: string | null
          id?: string
          name?: string | null
          raw?: Json | null
          synced_at?: string
          type?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lexware_contacts_client_id_fkey"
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
          cancel_requested: boolean
          client_id: string
          finished_at: string | null
          id: string
          mode: string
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
          cancel_requested?: boolean
          client_id: string
          finished_at?: string | null
          id?: string
          mode?: string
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
          cancel_requested?: boolean
          client_id?: string
          finished_at?: string | null
          id?: string
          mode?: string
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
          blocked_reason: string | null
          category_id: string | null
          category_name: string | null
          classification_tier:
            | Database["public"]["Enums"]["classification_tier"]
            | null
          client_id: string
          contact_id: string | null
          cost_usd: number | null
          created_at: string
          decision_ref: string | null
          error_detail: string | null
          id: string
          input_tokens: number
          invoice_number: string | null
          issue_date: string | null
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
          blocked_reason?: string | null
          category_id?: string | null
          category_name?: string | null
          classification_tier?:
            | Database["public"]["Enums"]["classification_tier"]
            | null
          client_id: string
          contact_id?: string | null
          cost_usd?: number | null
          created_at?: string
          decision_ref?: string | null
          error_detail?: string | null
          id?: string
          input_tokens?: number
          invoice_number?: string | null
          issue_date?: string | null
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
          blocked_reason?: string | null
          category_id?: string | null
          category_name?: string | null
          classification_tier?:
            | Database["public"]["Enums"]["classification_tier"]
            | null
          client_id?: string
          contact_id?: string | null
          cost_usd?: number | null
          created_at?: string
          decision_ref?: string | null
          error_detail?: string | null
          id?: string
          input_tokens?: number
          invoice_number?: string | null
          issue_date?: string | null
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
      voucher_extractions: {
        Row: {
          bill_kind: string | null
          category_group: string | null
          client_id: string
          created_at: string
          extracted: Json
          flags: string[]
          id: string
          input_tokens: number
          lexware_voucher_id: string
          model: string | null
          output_tokens: number
          pdf_hash: string
          source: string
        }
        Insert: {
          bill_kind?: string | null
          category_group?: string | null
          client_id: string
          created_at?: string
          extracted: Json
          flags?: string[]
          id?: string
          input_tokens?: number
          lexware_voucher_id: string
          model?: string | null
          output_tokens?: number
          pdf_hash: string
          source: string
        }
        Update: {
          bill_kind?: string | null
          category_group?: string | null
          client_id?: string
          created_at?: string
          extracted?: Json
          flags?: string[]
          id?: string
          input_tokens?: number
          lexware_voucher_id?: string
          model?: string | null
          output_tokens?: number
          pdf_hash?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "voucher_extractions_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      voucher_resets: {
        Row: {
          client_id: string
          id: string
          reset_at: string
          reset_by: string | null
          voucher_id: string
        }
        Insert: {
          client_id: string
          id?: string
          reset_at?: string
          reset_by?: string | null
          voucher_id: string
        }
        Update: {
          client_id?: string
          id?: string
          reset_at?: string
          reset_by?: string | null
          voucher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "voucher_resets_client_id_fkey"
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
      show_limit: { Args: never; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
    }
    Enums: {
      classification_tier:
        | "cache"
        | "filtered"
        | "wide"
        | "zugferd"
        | "pattern"
        | "vendor_dominant"
        | "claude"
        | "human"
        | "blocked_contact"
        | "exception"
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
        | "possible_duplicate"
        | "self_match"
        | "insufficient_data"
        | "unsupported_type"
        | "blocked_contact"
        | "pending_review"
        | "rejected"
        | "permanently_failed"
        | "failed_category"
        | "contact_checked"
      run_status:
        | "running"
        | "completed"
        | "completed_with_errors"
        | "failed"
        | "cancelled"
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
      classification_tier: [
        "cache",
        "filtered",
        "wide",
        "zugferd",
        "pattern",
        "vendor_dominant",
        "claude",
        "human",
        "blocked_contact",
        "exception",
      ],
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
        "possible_duplicate",
        "self_match",
        "insufficient_data",
        "unsupported_type",
        "blocked_contact",
        "pending_review",
        "rejected",
        "permanently_failed",
        "failed_category",
        "contact_checked",
      ],
      run_status: [
        "running",
        "completed",
        "completed_with_errors",
        "failed",
        "cancelled",
      ],
      staff_role: ["owner", "staff"],
      verify_status: ["ok", "failed", "never_tested"],
    },
  },
} as const
