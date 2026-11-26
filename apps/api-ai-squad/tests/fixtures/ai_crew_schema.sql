--
-- PostgreSQL database dump
--


-- Dumped from database version 18.6 (Debian 18.6-1.pgdg12+2)
-- Dumped by pg_dump version 18.6 (Debian 18.6-1.pgdg12+2)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: ai_crew; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA ai_crew;


--
-- Name: recusa_alterar_publicada(); Type: FUNCTION; Schema: ai_crew; Owner: -
--

CREATE FUNCTION ai_crew.recusa_alterar_publicada() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
        BEGIN
            IF OLD.status = 'published' THEN
                RAISE EXCEPTION
                    'versao publicada e imutavel (INV-10): %.% id=%',
                    TG_TABLE_SCHEMA, TG_TABLE_NAME, OLD.id
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            RETURN NEW;
        END;
        $$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: dossier; Type: TABLE; Schema: ai_crew; Owner: -
--

CREATE TABLE ai_crew.dossier (
    id bigint NOT NULL,
    slug text NOT NULL,
    published_version_id bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    tenant_id text,
    created_by text,
    archived_at timestamp with time zone,
    archived_by text
);


--
-- Name: dossier_id_seq; Type: SEQUENCE; Schema: ai_crew; Owner: -
--

ALTER TABLE ai_crew.dossier ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME ai_crew.dossier_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: dossier_slice; Type: TABLE; Schema: ai_crew; Owner: -
--

CREATE TABLE ai_crew.dossier_slice (
    id bigint NOT NULL,
    dossier_id bigint NOT NULL,
    filename text NOT NULL,
    published_version_id bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: dossier_slice_id_seq; Type: SEQUENCE; Schema: ai_crew; Owner: -
--

ALTER TABLE ai_crew.dossier_slice ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME ai_crew.dossier_slice_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: dossier_slice_version; Type: TABLE; Schema: ai_crew; Owner: -
--

CREATE TABLE ai_crew.dossier_slice_version (
    dossier_slice_id bigint NOT NULL,
    slice text NOT NULL,
    sources text[] DEFAULT '{}'::text[] NOT NULL,
    body text,
    ordinal integer NOT NULL,
    id bigint NOT NULL,
    version integer NOT NULL,
    status text NOT NULL,
    content_hash text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    published_at timestamp with time zone,
    CONSTRAINT ck_dossier_slice_version_published_at CHECK (((status = 'published'::text) = (published_at IS NOT NULL))),
    CONSTRAINT ck_dossier_slice_version_status CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text])))
);


--
-- Name: dossier_slice_version_id_seq; Type: SEQUENCE; Schema: ai_crew; Owner: -
--

ALTER TABLE ai_crew.dossier_slice_version ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME ai_crew.dossier_slice_version_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: dossier_version; Type: TABLE; Schema: ai_crew; Owner: -
--

CREATE TABLE ai_crew.dossier_version (
    dossier_id bigint NOT NULL,
    name text NOT NULL,
    description text,
    sources text[] DEFAULT '{}'::text[] NOT NULL,
    index_body text,
    source_path text,
    id bigint NOT NULL,
    version integer NOT NULL,
    status text NOT NULL,
    content_hash text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    published_at timestamp with time zone,
    CONSTRAINT ck_dossier_version_published_at CHECK (((status = 'published'::text) = (published_at IS NOT NULL))),
    CONSTRAINT ck_dossier_version_status CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text])))
);


--
-- Name: dossier_version_id_seq; Type: SEQUENCE; Schema: ai_crew; Owner: -
--

ALTER TABLE ai_crew.dossier_version ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME ai_crew.dossier_version_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: expert; Type: TABLE; Schema: ai_crew; Owner: -
--

CREATE TABLE ai_crew.expert (
    id bigint NOT NULL,
    slug text NOT NULL,
    published_version_id bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    tenant_id text,
    created_by text,
    archived_at timestamp with time zone,
    archived_by text
);


--
-- Name: expert_dossier; Type: TABLE; Schema: ai_crew; Owner: -
--

CREATE TABLE ai_crew.expert_dossier (
    expert_version_id bigint NOT NULL,
    dossier_id bigint NOT NULL
);


--
-- Name: expert_dossier_slice; Type: TABLE; Schema: ai_crew; Owner: -
--

CREATE TABLE ai_crew.expert_dossier_slice (
    expert_version_id bigint NOT NULL,
    dossier_slice_id bigint NOT NULL,
    purpose text
);


--
-- Name: expert_id_seq; Type: SEQUENCE; Schema: ai_crew; Owner: -
--

ALTER TABLE ai_crew.expert ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME ai_crew.expert_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: expert_method; Type: TABLE; Schema: ai_crew; Owner: -
--

CREATE TABLE ai_crew.expert_method (
    expert_version_id bigint NOT NULL,
    method_id bigint NOT NULL,
    purpose text,
    modes text[] DEFAULT '{}'::text[] NOT NULL,
    ordinal integer NOT NULL
);


--
-- Name: expert_version; Type: TABLE; Schema: ai_crew; Owner: -
--

CREATE TABLE ai_crew.expert_version (
    expert_id bigint NOT NULL,
    name text NOT NULL,
    archetype text NOT NULL,
    description text,
    model text,
    uses_methods boolean DEFAULT false NOT NULL,
    uses_dossiers boolean DEFAULT false NOT NULL,
    uses_datasets boolean DEFAULT false NOT NULL,
    default_knowledge text[] DEFAULT '{}'::text[] NOT NULL,
    persona text,
    tensions text[] DEFAULT '{}'::text[] NOT NULL,
    source_path text,
    id bigint NOT NULL,
    version integer NOT NULL,
    status text NOT NULL,
    content_hash text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    published_at timestamp with time zone,
    CONSTRAINT ck_expert_version_archetype CHECK ((archetype = ANY (ARRAY['expert'::text, 'thinking-lens'::text, 'stakeholder'::text, 'evaluator'::text, 'synthesizer'::text]))),
    CONSTRAINT ck_expert_version_published_at CHECK (((status = 'published'::text) = (published_at IS NOT NULL))),
    CONSTRAINT ck_expert_version_status CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text])))
);


--
-- Name: expert_version_id_seq; Type: SEQUENCE; Schema: ai_crew; Owner: -
--

ALTER TABLE ai_crew.expert_version ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME ai_crew.expert_version_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: method; Type: TABLE; Schema: ai_crew; Owner: -
--

CREATE TABLE ai_crew.method (
    id bigint NOT NULL,
    slug text NOT NULL,
    published_version_id bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    tenant_id text,
    created_by text,
    archived_at timestamp with time zone,
    archived_by text
);


--
-- Name: method_id_seq; Type: SEQUENCE; Schema: ai_crew; Owner: -
--

ALTER TABLE ai_crew.method ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME ai_crew.method_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: method_version; Type: TABLE; Schema: ai_crew; Owner: -
--

CREATE TABLE ai_crew.method_version (
    method_id bigint NOT NULL,
    name text NOT NULL,
    kind text NOT NULL,
    description text,
    sources text[] DEFAULT '{}'::text[] NOT NULL,
    modes text[] DEFAULT '{}'::text[] NOT NULL,
    body text,
    source_path text,
    id bigint NOT NULL,
    version integer NOT NULL,
    status text NOT NULL,
    content_hash text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    published_at timestamp with time zone,
    CONSTRAINT ck_method_version_kind CHECK ((kind = ANY (ARRAY['technique'::text, 'framework'::text, 'rubric'::text]))),
    CONSTRAINT ck_method_version_published_at CHECK (((status = 'published'::text) = (published_at IS NOT NULL))),
    CONSTRAINT ck_method_version_status CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text])))
);


--
-- Name: method_version_id_seq; Type: SEQUENCE; Schema: ai_crew; Owner: -
--

ALTER TABLE ai_crew.method_version ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME ai_crew.method_version_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: method_visual_artifact; Type: TABLE; Schema: ai_crew; Owner: -
--

CREATE TABLE ai_crew.method_visual_artifact (
    method_version_id bigint NOT NULL,
    visual_artifact_id bigint NOT NULL
);


--
-- Name: squad; Type: TABLE; Schema: ai_crew; Owner: -
--

CREATE TABLE ai_crew.squad (
    id bigint NOT NULL,
    slug text NOT NULL,
    published_version_id bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    tenant_id text,
    created_by text,
    archived_at timestamp with time zone,
    archived_by text
);


--
-- Name: squad_expert; Type: TABLE; Schema: ai_crew; Owner: -
--

CREATE TABLE ai_crew.squad_expert (
    squad_version_id bigint NOT NULL,
    expert_id bigint NOT NULL,
    role_id text NOT NULL,
    dossier_id bigint,
    ordinal integer NOT NULL
);


--
-- Name: squad_id_seq; Type: SEQUENCE; Schema: ai_crew; Owner: -
--

ALTER TABLE ai_crew.squad ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME ai_crew.squad_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: squad_method; Type: TABLE; Schema: ai_crew; Owner: -
--

CREATE TABLE ai_crew.squad_method (
    squad_version_id bigint NOT NULL,
    method_id bigint NOT NULL,
    link_kind text DEFAULT 'quality_gate_rubric'::text NOT NULL,
    CONSTRAINT ck_squad_method_link_kind CHECK ((link_kind = 'quality_gate_rubric'::text))
);


--
-- Name: squad_phase; Type: TABLE; Schema: ai_crew; Owner: -
--

CREATE TABLE ai_crew.squad_phase (
    squad_version_id bigint NOT NULL,
    phase_id text NOT NULL,
    name text,
    primitive text,
    participants text[] DEFAULT '{}'::text[] NOT NULL,
    tasks jsonb DEFAULT '{}'::jsonb NOT NULL,
    rounds text[] DEFAULT '{}'::text[] NOT NULL,
    slots jsonb DEFAULT '{}'::jsonb NOT NULL,
    artifact text,
    variant text,
    gate text,
    hitl text DEFAULT 'nunca'::text NOT NULL,
    ordinal integer NOT NULL,
    task text,
    budget integer,
    consolidate text,
    writer text,
    CONSTRAINT ck_squad_phase_budget CHECK (((budget IS NULL) OR (budget >= 0))),
    CONSTRAINT ck_squad_phase_hitl CHECK ((hitl = ANY (ARRAY['nunca'::text, 'manual'::text, 'sempre'::text])))
);


--
-- Name: squad_role; Type: TABLE; Schema: ai_crew; Owner: -
--

CREATE TABLE ai_crew.squad_role (
    squad_version_id bigint NOT NULL,
    role_id text NOT NULL,
    archetype text,
    hint text,
    min_count integer,
    max_count integer,
    ordinal integer NOT NULL,
    CONSTRAINT ck_squad_role_archetype CHECK (((archetype IS NULL) OR (archetype = ANY (ARRAY['expert'::text, 'thinking-lens'::text, 'stakeholder'::text, 'evaluator'::text, 'synthesizer'::text]))))
);


--
-- Name: squad_version; Type: TABLE; Schema: ai_crew; Owner: -
--

CREATE TABLE ai_crew.squad_version (
    squad_id bigint NOT NULL,
    name text NOT NULL,
    description text,
    language text DEFAULT 'pt-BR'::text NOT NULL,
    origin text NOT NULL,
    orchestrator_title text,
    context text,
    posture text[] DEFAULT '{}'::text[] NOT NULL,
    backbone text,
    recipe_origin text,
    quality_gate_enabled boolean DEFAULT false NOT NULL,
    quality_gate_judge_model text,
    synthesizer_fallback_expert_id bigint,
    source_path text,
    id bigint NOT NULL,
    version integer NOT NULL,
    status text NOT NULL,
    content_hash text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    published_at timestamp with time zone,
    objective_goal text,
    objective_decision text,
    objective_truth text,
    context_strategic text,
    CONSTRAINT ck_squad_version_origin CHECK ((origin = ANY (ARRAY['squads'::text, 'squads-inprogress'::text, 'recipe-template'::text, 'panel'::text]))),
    CONSTRAINT ck_squad_version_published_at CHECK (((status = 'published'::text) = (published_at IS NOT NULL))),
    CONSTRAINT ck_squad_version_status CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text])))
);


--
-- Name: squad_version_id_seq; Type: SEQUENCE; Schema: ai_crew; Owner: -
--

ALTER TABLE ai_crew.squad_version ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME ai_crew.squad_version_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: squad_visual_artifact; Type: TABLE; Schema: ai_crew; Owner: -
--

CREATE TABLE ai_crew.squad_visual_artifact (
    squad_version_id bigint NOT NULL,
    visual_artifact_id bigint NOT NULL,
    link_kind text DEFAULT 'readout_template'::text NOT NULL,
    CONSTRAINT ck_squad_visual_artifact_link_kind CHECK ((link_kind = 'readout_template'::text))
);


--
-- Name: visual_artifact; Type: TABLE; Schema: ai_crew; Owner: -
--

CREATE TABLE ai_crew.visual_artifact (
    id bigint NOT NULL,
    path text NOT NULL,
    category text NOT NULL,
    published_version_id bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_visual_artifact_category CHECK ((category = ANY (ARRAY['method'::text, 'readout'::text, 'partial'::text])))
);


--
-- Name: visual_artifact_id_seq; Type: SEQUENCE; Schema: ai_crew; Owner: -
--

ALTER TABLE ai_crew.visual_artifact ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME ai_crew.visual_artifact_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: visual_artifact_version; Type: TABLE; Schema: ai_crew; Owner: -
--

CREATE TABLE ai_crew.visual_artifact_version (
    visual_artifact_id bigint NOT NULL,
    filename text NOT NULL,
    html text NOT NULL,
    context_schema text,
    source_path text NOT NULL,
    id bigint NOT NULL,
    version integer NOT NULL,
    status text NOT NULL,
    content_hash text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    published_at timestamp with time zone,
    CONSTRAINT ck_visual_artifact_version_published_at CHECK (((status = 'published'::text) = (published_at IS NOT NULL))),
    CONSTRAINT ck_visual_artifact_version_status CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text])))
);


--
-- Name: visual_artifact_version_id_seq; Type: SEQUENCE; Schema: ai_crew; Owner: -
--

ALTER TABLE ai_crew.visual_artifact_version ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME ai_crew.visual_artifact_version_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: dossier dossier_pkey; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.dossier
    ADD CONSTRAINT dossier_pkey PRIMARY KEY (id);


--
-- Name: dossier_slice dossier_slice_pkey; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.dossier_slice
    ADD CONSTRAINT dossier_slice_pkey PRIMARY KEY (id);


--
-- Name: dossier_slice_version dossier_slice_version_pkey; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.dossier_slice_version
    ADD CONSTRAINT dossier_slice_version_pkey PRIMARY KEY (id);


--
-- Name: dossier_version dossier_version_pkey; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.dossier_version
    ADD CONSTRAINT dossier_version_pkey PRIMARY KEY (id);


--
-- Name: expert_dossier expert_dossier_pkey; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.expert_dossier
    ADD CONSTRAINT expert_dossier_pkey PRIMARY KEY (expert_version_id, dossier_id);


--
-- Name: expert_dossier_slice expert_dossier_slice_pkey; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.expert_dossier_slice
    ADD CONSTRAINT expert_dossier_slice_pkey PRIMARY KEY (expert_version_id, dossier_slice_id);


--
-- Name: expert_method expert_method_pkey; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.expert_method
    ADD CONSTRAINT expert_method_pkey PRIMARY KEY (expert_version_id, method_id);


--
-- Name: expert expert_pkey; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.expert
    ADD CONSTRAINT expert_pkey PRIMARY KEY (id);


--
-- Name: expert_version expert_version_pkey; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.expert_version
    ADD CONSTRAINT expert_version_pkey PRIMARY KEY (id);


--
-- Name: method method_pkey; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.method
    ADD CONSTRAINT method_pkey PRIMARY KEY (id);


--
-- Name: method_version method_version_pkey; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.method_version
    ADD CONSTRAINT method_version_pkey PRIMARY KEY (id);


--
-- Name: method_visual_artifact method_visual_artifact_pkey; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.method_visual_artifact
    ADD CONSTRAINT method_visual_artifact_pkey PRIMARY KEY (method_version_id, visual_artifact_id);


--
-- Name: squad_expert squad_expert_pkey; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.squad_expert
    ADD CONSTRAINT squad_expert_pkey PRIMARY KEY (squad_version_id, expert_id);


--
-- Name: squad_method squad_method_pkey; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.squad_method
    ADD CONSTRAINT squad_method_pkey PRIMARY KEY (squad_version_id, method_id);


--
-- Name: squad_phase squad_phase_pkey; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.squad_phase
    ADD CONSTRAINT squad_phase_pkey PRIMARY KEY (squad_version_id, phase_id);


--
-- Name: squad squad_pkey; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.squad
    ADD CONSTRAINT squad_pkey PRIMARY KEY (id);


--
-- Name: squad_version squad_version_pkey; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.squad_version
    ADD CONSTRAINT squad_version_pkey PRIMARY KEY (id);


--
-- Name: squad_visual_artifact squad_visual_artifact_pkey; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.squad_visual_artifact
    ADD CONSTRAINT squad_visual_artifact_pkey PRIMARY KEY (squad_version_id, visual_artifact_id);


--
-- Name: dossier_slice uq_dossier_slice_arquivo; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.dossier_slice
    ADD CONSTRAINT uq_dossier_slice_arquivo UNIQUE (dossier_id, filename);


--
-- Name: dossier_slice_version uq_dossier_slice_version_identidade; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.dossier_slice_version
    ADD CONSTRAINT uq_dossier_slice_version_identidade UNIQUE (id, dossier_slice_id);


--
-- Name: dossier_slice_version uq_dossier_slice_version_seq; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.dossier_slice_version
    ADD CONSTRAINT uq_dossier_slice_version_seq UNIQUE (dossier_slice_id, version);


--
-- Name: dossier_version uq_dossier_version_identidade; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.dossier_version
    ADD CONSTRAINT uq_dossier_version_identidade UNIQUE (id, dossier_id);


--
-- Name: dossier_version uq_dossier_version_seq; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.dossier_version
    ADD CONSTRAINT uq_dossier_version_seq UNIQUE (dossier_id, version);


--
-- Name: expert_version uq_expert_version_identidade; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.expert_version
    ADD CONSTRAINT uq_expert_version_identidade UNIQUE (id, expert_id);


--
-- Name: expert_version uq_expert_version_seq; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.expert_version
    ADD CONSTRAINT uq_expert_version_seq UNIQUE (expert_id, version);


--
-- Name: method_version uq_method_version_identidade; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.method_version
    ADD CONSTRAINT uq_method_version_identidade UNIQUE (id, method_id);


--
-- Name: method_version uq_method_version_seq; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.method_version
    ADD CONSTRAINT uq_method_version_seq UNIQUE (method_id, version);


--
-- Name: squad_role uq_squad_role_papel; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.squad_role
    ADD CONSTRAINT uq_squad_role_papel PRIMARY KEY (squad_version_id, role_id);


--
-- Name: squad_version uq_squad_version_identidade; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.squad_version
    ADD CONSTRAINT uq_squad_version_identidade UNIQUE (id, squad_id);


--
-- Name: squad_version uq_squad_version_seq; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.squad_version
    ADD CONSTRAINT uq_squad_version_seq UNIQUE (squad_id, version);


--
-- Name: visual_artifact uq_visual_artifact_path; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.visual_artifact
    ADD CONSTRAINT uq_visual_artifact_path UNIQUE (path);


--
-- Name: visual_artifact_version uq_visual_artifact_version_identidade; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.visual_artifact_version
    ADD CONSTRAINT uq_visual_artifact_version_identidade UNIQUE (id, visual_artifact_id);


--
-- Name: visual_artifact_version uq_visual_artifact_version_seq; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.visual_artifact_version
    ADD CONSTRAINT uq_visual_artifact_version_seq UNIQUE (visual_artifact_id, version);


--
-- Name: visual_artifact visual_artifact_pkey; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.visual_artifact
    ADD CONSTRAINT visual_artifact_pkey PRIMARY KEY (id);


--
-- Name: visual_artifact_version visual_artifact_version_pkey; Type: CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.visual_artifact_version
    ADD CONSTRAINT visual_artifact_version_pkey PRIMARY KEY (id);


--
-- Name: ix_ai_crew_dossier_tenant_id; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE INDEX ix_ai_crew_dossier_tenant_id ON ai_crew.dossier USING btree (tenant_id);


--
-- Name: ix_ai_crew_expert_tenant_id; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE INDEX ix_ai_crew_expert_tenant_id ON ai_crew.expert USING btree (tenant_id);


--
-- Name: ix_ai_crew_method_tenant_id; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE INDEX ix_ai_crew_method_tenant_id ON ai_crew.method USING btree (tenant_id);


--
-- Name: ix_ai_crew_squad_tenant_id; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE INDEX ix_ai_crew_squad_tenant_id ON ai_crew.squad USING btree (tenant_id);


--
-- Name: ix_dossier_ativo; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE INDEX ix_dossier_ativo ON ai_crew.dossier USING btree (slug) WHERE (archived_at IS NULL);


--
-- Name: ix_dossier_slice_dossier; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE INDEX ix_dossier_slice_dossier ON ai_crew.dossier_slice USING btree (dossier_id);


--
-- Name: ix_expert_ativo; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE INDEX ix_expert_ativo ON ai_crew.expert USING btree (slug) WHERE (archived_at IS NULL);


--
-- Name: ix_expert_dossier_dossier; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE INDEX ix_expert_dossier_dossier ON ai_crew.expert_dossier USING btree (dossier_id);


--
-- Name: ix_expert_dossier_slice_slice; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE INDEX ix_expert_dossier_slice_slice ON ai_crew.expert_dossier_slice USING btree (dossier_slice_id);


--
-- Name: ix_expert_method_method; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE INDEX ix_expert_method_method ON ai_crew.expert_method USING btree (method_id);


--
-- Name: ix_method_ativo; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE INDEX ix_method_ativo ON ai_crew.method USING btree (slug) WHERE (archived_at IS NULL);


--
-- Name: ix_method_visual_artifact_artefato; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE INDEX ix_method_visual_artifact_artefato ON ai_crew.method_visual_artifact USING btree (visual_artifact_id);


--
-- Name: ix_squad_ativo; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE INDEX ix_squad_ativo ON ai_crew.squad USING btree (slug) WHERE (archived_at IS NULL);


--
-- Name: ix_squad_expert_expert; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE INDEX ix_squad_expert_expert ON ai_crew.squad_expert USING btree (expert_id);


--
-- Name: ix_squad_expert_papel; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE INDEX ix_squad_expert_papel ON ai_crew.squad_expert USING btree (squad_version_id, role_id);


--
-- Name: ix_squad_method_method; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE INDEX ix_squad_method_method ON ai_crew.squad_method USING btree (method_id);


--
-- Name: ix_squad_visual_artifact_artefato; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE INDEX ix_squad_visual_artifact_artefato ON ai_crew.squad_visual_artifact USING btree (visual_artifact_id);


--
-- Name: uq_dossier_slice_version_um_rascunho; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE UNIQUE INDEX uq_dossier_slice_version_um_rascunho ON ai_crew.dossier_slice_version USING btree (dossier_slice_id) WHERE (status = 'draft'::text);


--
-- Name: uq_dossier_slug_compartilhado; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE UNIQUE INDEX uq_dossier_slug_compartilhado ON ai_crew.dossier USING btree (slug) WHERE (tenant_id IS NULL);


--
-- Name: uq_dossier_slug_do_tenant; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE UNIQUE INDEX uq_dossier_slug_do_tenant ON ai_crew.dossier USING btree (tenant_id, slug) WHERE (tenant_id IS NOT NULL);


--
-- Name: uq_dossier_version_um_rascunho; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE UNIQUE INDEX uq_dossier_version_um_rascunho ON ai_crew.dossier_version USING btree (dossier_id) WHERE (status = 'draft'::text);


--
-- Name: uq_expert_slug_compartilhado; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE UNIQUE INDEX uq_expert_slug_compartilhado ON ai_crew.expert USING btree (slug) WHERE (tenant_id IS NULL);


--
-- Name: uq_expert_slug_do_tenant; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE UNIQUE INDEX uq_expert_slug_do_tenant ON ai_crew.expert USING btree (tenant_id, slug) WHERE (tenant_id IS NOT NULL);


--
-- Name: uq_expert_version_um_rascunho; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE UNIQUE INDEX uq_expert_version_um_rascunho ON ai_crew.expert_version USING btree (expert_id) WHERE (status = 'draft'::text);


--
-- Name: uq_method_slug_compartilhado; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE UNIQUE INDEX uq_method_slug_compartilhado ON ai_crew.method USING btree (slug) WHERE (tenant_id IS NULL);


--
-- Name: uq_method_slug_do_tenant; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE UNIQUE INDEX uq_method_slug_do_tenant ON ai_crew.method USING btree (tenant_id, slug) WHERE (tenant_id IS NOT NULL);


--
-- Name: uq_method_version_um_rascunho; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE UNIQUE INDEX uq_method_version_um_rascunho ON ai_crew.method_version USING btree (method_id) WHERE (status = 'draft'::text);


--
-- Name: uq_squad_slug_compartilhado; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE UNIQUE INDEX uq_squad_slug_compartilhado ON ai_crew.squad USING btree (slug) WHERE (tenant_id IS NULL);


--
-- Name: uq_squad_slug_do_tenant; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE UNIQUE INDEX uq_squad_slug_do_tenant ON ai_crew.squad USING btree (tenant_id, slug) WHERE (tenant_id IS NOT NULL);


--
-- Name: uq_squad_version_um_rascunho; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE UNIQUE INDEX uq_squad_version_um_rascunho ON ai_crew.squad_version USING btree (squad_id) WHERE (status = 'draft'::text);


--
-- Name: uq_visual_artifact_version_um_rascunho; Type: INDEX; Schema: ai_crew; Owner: -
--

CREATE UNIQUE INDEX uq_visual_artifact_version_um_rascunho ON ai_crew.visual_artifact_version USING btree (visual_artifact_id) WHERE (status = 'draft'::text);


--
-- Name: dossier_slice_version trg_dossier_slice_version_imutavel; Type: TRIGGER; Schema: ai_crew; Owner: -
--

CREATE TRIGGER trg_dossier_slice_version_imutavel BEFORE DELETE OR UPDATE ON ai_crew.dossier_slice_version FOR EACH ROW EXECUTE FUNCTION ai_crew.recusa_alterar_publicada();


--
-- Name: dossier_version trg_dossier_version_imutavel; Type: TRIGGER; Schema: ai_crew; Owner: -
--

CREATE TRIGGER trg_dossier_version_imutavel BEFORE DELETE OR UPDATE ON ai_crew.dossier_version FOR EACH ROW EXECUTE FUNCTION ai_crew.recusa_alterar_publicada();


--
-- Name: expert_version trg_expert_version_imutavel; Type: TRIGGER; Schema: ai_crew; Owner: -
--

CREATE TRIGGER trg_expert_version_imutavel BEFORE DELETE OR UPDATE ON ai_crew.expert_version FOR EACH ROW EXECUTE FUNCTION ai_crew.recusa_alterar_publicada();


--
-- Name: method_version trg_method_version_imutavel; Type: TRIGGER; Schema: ai_crew; Owner: -
--

CREATE TRIGGER trg_method_version_imutavel BEFORE DELETE OR UPDATE ON ai_crew.method_version FOR EACH ROW EXECUTE FUNCTION ai_crew.recusa_alterar_publicada();


--
-- Name: squad_version trg_squad_version_imutavel; Type: TRIGGER; Schema: ai_crew; Owner: -
--

CREATE TRIGGER trg_squad_version_imutavel BEFORE DELETE OR UPDATE ON ai_crew.squad_version FOR EACH ROW EXECUTE FUNCTION ai_crew.recusa_alterar_publicada();


--
-- Name: visual_artifact_version trg_visual_artifact_version_imutavel; Type: TRIGGER; Schema: ai_crew; Owner: -
--

CREATE TRIGGER trg_visual_artifact_version_imutavel BEFORE DELETE OR UPDATE ON ai_crew.visual_artifact_version FOR EACH ROW EXECUTE FUNCTION ai_crew.recusa_alterar_publicada();


--
-- Name: dossier_slice dossier_slice_dossier_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.dossier_slice
    ADD CONSTRAINT dossier_slice_dossier_id_fkey FOREIGN KEY (dossier_id) REFERENCES ai_crew.dossier(id) ON DELETE CASCADE;


--
-- Name: dossier_slice_version dossier_slice_version_dossier_slice_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.dossier_slice_version
    ADD CONSTRAINT dossier_slice_version_dossier_slice_id_fkey FOREIGN KEY (dossier_slice_id) REFERENCES ai_crew.dossier_slice(id) ON DELETE CASCADE;


--
-- Name: dossier_version dossier_version_dossier_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.dossier_version
    ADD CONSTRAINT dossier_version_dossier_id_fkey FOREIGN KEY (dossier_id) REFERENCES ai_crew.dossier(id) ON DELETE CASCADE;


--
-- Name: expert_dossier expert_dossier_dossier_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.expert_dossier
    ADD CONSTRAINT expert_dossier_dossier_id_fkey FOREIGN KEY (dossier_id) REFERENCES ai_crew.dossier(id) ON DELETE RESTRICT;


--
-- Name: expert_dossier expert_dossier_expert_version_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.expert_dossier
    ADD CONSTRAINT expert_dossier_expert_version_id_fkey FOREIGN KEY (expert_version_id) REFERENCES ai_crew.expert_version(id) ON DELETE CASCADE;


--
-- Name: expert_dossier_slice expert_dossier_slice_dossier_slice_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.expert_dossier_slice
    ADD CONSTRAINT expert_dossier_slice_dossier_slice_id_fkey FOREIGN KEY (dossier_slice_id) REFERENCES ai_crew.dossier_slice(id) ON DELETE RESTRICT;


--
-- Name: expert_dossier_slice expert_dossier_slice_expert_version_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.expert_dossier_slice
    ADD CONSTRAINT expert_dossier_slice_expert_version_id_fkey FOREIGN KEY (expert_version_id) REFERENCES ai_crew.expert_version(id) ON DELETE CASCADE;


--
-- Name: expert_method expert_method_expert_version_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.expert_method
    ADD CONSTRAINT expert_method_expert_version_id_fkey FOREIGN KEY (expert_version_id) REFERENCES ai_crew.expert_version(id) ON DELETE CASCADE;


--
-- Name: expert_method expert_method_method_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.expert_method
    ADD CONSTRAINT expert_method_method_id_fkey FOREIGN KEY (method_id) REFERENCES ai_crew.method(id) ON DELETE RESTRICT;


--
-- Name: expert_version expert_version_expert_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.expert_version
    ADD CONSTRAINT expert_version_expert_id_fkey FOREIGN KEY (expert_id) REFERENCES ai_crew.expert(id) ON DELETE CASCADE;


--
-- Name: dossier fk_dossier_published_version; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.dossier
    ADD CONSTRAINT fk_dossier_published_version FOREIGN KEY (published_version_id, id) REFERENCES ai_crew.dossier_version(id, dossier_id) ON DELETE RESTRICT;


--
-- Name: dossier_slice fk_dossier_slice_published_version; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.dossier_slice
    ADD CONSTRAINT fk_dossier_slice_published_version FOREIGN KEY (published_version_id, id) REFERENCES ai_crew.dossier_slice_version(id, dossier_slice_id) ON DELETE RESTRICT;


--
-- Name: expert fk_expert_published_version; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.expert
    ADD CONSTRAINT fk_expert_published_version FOREIGN KEY (published_version_id, id) REFERENCES ai_crew.expert_version(id, expert_id) ON DELETE RESTRICT;


--
-- Name: method fk_method_published_version; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.method
    ADD CONSTRAINT fk_method_published_version FOREIGN KEY (published_version_id, id) REFERENCES ai_crew.method_version(id, method_id) ON DELETE RESTRICT;


--
-- Name: squad_expert fk_squad_expert_papel; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.squad_expert
    ADD CONSTRAINT fk_squad_expert_papel FOREIGN KEY (squad_version_id, role_id) REFERENCES ai_crew.squad_role(squad_version_id, role_id) ON DELETE RESTRICT;


--
-- Name: squad fk_squad_published_version; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.squad
    ADD CONSTRAINT fk_squad_published_version FOREIGN KEY (published_version_id, id) REFERENCES ai_crew.squad_version(id, squad_id) ON DELETE RESTRICT;


--
-- Name: visual_artifact fk_visual_artifact_published_version; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.visual_artifact
    ADD CONSTRAINT fk_visual_artifact_published_version FOREIGN KEY (published_version_id, id) REFERENCES ai_crew.visual_artifact_version(id, visual_artifact_id) ON DELETE RESTRICT;


--
-- Name: method_version method_version_method_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.method_version
    ADD CONSTRAINT method_version_method_id_fkey FOREIGN KEY (method_id) REFERENCES ai_crew.method(id) ON DELETE CASCADE;


--
-- Name: method_visual_artifact method_visual_artifact_method_version_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.method_visual_artifact
    ADD CONSTRAINT method_visual_artifact_method_version_id_fkey FOREIGN KEY (method_version_id) REFERENCES ai_crew.method_version(id) ON DELETE CASCADE;


--
-- Name: method_visual_artifact method_visual_artifact_visual_artifact_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.method_visual_artifact
    ADD CONSTRAINT method_visual_artifact_visual_artifact_id_fkey FOREIGN KEY (visual_artifact_id) REFERENCES ai_crew.visual_artifact(id) ON DELETE RESTRICT;


--
-- Name: squad_expert squad_expert_dossier_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.squad_expert
    ADD CONSTRAINT squad_expert_dossier_id_fkey FOREIGN KEY (dossier_id) REFERENCES ai_crew.dossier(id) ON DELETE RESTRICT;


--
-- Name: squad_expert squad_expert_expert_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.squad_expert
    ADD CONSTRAINT squad_expert_expert_id_fkey FOREIGN KEY (expert_id) REFERENCES ai_crew.expert(id) ON DELETE RESTRICT;


--
-- Name: squad_expert squad_expert_squad_version_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.squad_expert
    ADD CONSTRAINT squad_expert_squad_version_id_fkey FOREIGN KEY (squad_version_id) REFERENCES ai_crew.squad_version(id) ON DELETE CASCADE;


--
-- Name: squad_method squad_method_method_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.squad_method
    ADD CONSTRAINT squad_method_method_id_fkey FOREIGN KEY (method_id) REFERENCES ai_crew.method(id) ON DELETE RESTRICT;


--
-- Name: squad_method squad_method_squad_version_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.squad_method
    ADD CONSTRAINT squad_method_squad_version_id_fkey FOREIGN KEY (squad_version_id) REFERENCES ai_crew.squad_version(id) ON DELETE CASCADE;


--
-- Name: squad_phase squad_phase_squad_version_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.squad_phase
    ADD CONSTRAINT squad_phase_squad_version_id_fkey FOREIGN KEY (squad_version_id) REFERENCES ai_crew.squad_version(id) ON DELETE CASCADE;


--
-- Name: squad_role squad_role_squad_version_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.squad_role
    ADD CONSTRAINT squad_role_squad_version_id_fkey FOREIGN KEY (squad_version_id) REFERENCES ai_crew.squad_version(id) ON DELETE CASCADE;


--
-- Name: squad_version squad_version_squad_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.squad_version
    ADD CONSTRAINT squad_version_squad_id_fkey FOREIGN KEY (squad_id) REFERENCES ai_crew.squad(id) ON DELETE CASCADE;


--
-- Name: squad_version squad_version_synthesizer_fallback_expert_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.squad_version
    ADD CONSTRAINT squad_version_synthesizer_fallback_expert_id_fkey FOREIGN KEY (synthesizer_fallback_expert_id) REFERENCES ai_crew.expert(id) ON DELETE RESTRICT;


--
-- Name: squad_visual_artifact squad_visual_artifact_squad_version_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.squad_visual_artifact
    ADD CONSTRAINT squad_visual_artifact_squad_version_id_fkey FOREIGN KEY (squad_version_id) REFERENCES ai_crew.squad_version(id) ON DELETE CASCADE;


--
-- Name: squad_visual_artifact squad_visual_artifact_visual_artifact_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.squad_visual_artifact
    ADD CONSTRAINT squad_visual_artifact_visual_artifact_id_fkey FOREIGN KEY (visual_artifact_id) REFERENCES ai_crew.visual_artifact(id) ON DELETE RESTRICT;


--
-- Name: visual_artifact_version visual_artifact_version_visual_artifact_id_fkey; Type: FK CONSTRAINT; Schema: ai_crew; Owner: -
--

ALTER TABLE ONLY ai_crew.visual_artifact_version
    ADD CONSTRAINT visual_artifact_version_visual_artifact_id_fkey FOREIGN KEY (visual_artifact_id) REFERENCES ai_crew.visual_artifact(id) ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--


