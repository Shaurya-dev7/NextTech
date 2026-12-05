# NyayaSetu Odisha — Pre-ML Pipeline Read-Only Audit Report

> **Audit Scope:** Strictly read-only inspection of `data/raw/`, `models/inlegalbert/`, `src/`, `data/reference/`, `data/processed/`, and `frontend/` build status before implementing Phase 1/2 preprocessing and ML training pipelines.
> **Rule Compliance:** Zero raw files modified, zero models trained, zero existing frontend/backend files edited.

---

## 1. DDL Judicial Dataset Audit (`data/raw/ddl_judicial/ddl_odisha_2018.csv` & `keys/*.csv`)

* **Total Rows:** `256,311` (all Odisha, `state_code == 11`)
* **Total Columns:** `19`

### 1.1 Exact Columns, Dtypes & Non-Null Completeness

| # | Column | Inferred Dtype | Non-Null Count | Non-Null % | Notes |
|---:|:---|:---|---:|---:|:---|
| 1 | `ddl_case_id` | `str` | 256,311 | 100.00% | Unique composite DDL ID |
| 2 | `year` | `int64` | 256,311 | 100.00% | `2018` |
| 3 | `state_code` | `int64` | 256,311 | 100.00% | `11` (Orissa / Odisha) |
| 4 | `dist_code` | `int64` | 256,311 | 100.00% | `8` = Khordha/BBSR, `1` = Cuttack |
| 5 | `court_no` | `int64` | 256,311 | 100.00% | Joins with `cases_court_key.csv` |
| 6 | `cino` | `str` | 256,311 | 100.00% | Case Identification Number |
| 7 | `judge_position` | `str` | 256,311 | 100.00% | E.g. `chief judicial magistrate` |
| 8 | `female_defendant` | `str` | 256,311 | 100.00% | Contains sentinel `-9998 unclear` |
| 9 | `female_petitioner` | `str` | 256,311 | 100.00% | Contains sentinel `-9998 unclear` |
| 10 | `female_adv_def` | `int64` | 256,311 | 100.00% | Uses `-9999` sentinel for missing |
| 11 | `female_adv_pet` | `int64` | 256,311 | 100.00% | Uses `-9999` sentinel for missing |
| 12 | `type_name` | `int64` | 256,311 | 100.00% | Joins `type_name_key.csv` (`year == 2018`) |
| 13 | `purpose_name` | `float64` | 247,932 | 96.73% | `8,379` nulls; joins `purpose_name_key.csv` (`year == 2018`) |
| 14 | `disp_name` | `int64` | 256,311 | 100.00% | Joins `disp_name_key.csv` (`year == 2018`); code `27` = missing |
| 15 | `date_of_filing` | `str` | 256,311 | 100.00% | ISO `YYYY-MM-DD` |
| 16 | `date_of_decision` | `str` | 60,099 | 23.45% | ISO `YYYY-MM-DD` (disposed cases only) |
| 17 | `date_first_list` | `str` | 245,134 | 95.64% | ISO `YYYY-MM-DD` |
| 18 | `date_last_list` | `str` | 256,311 | 100.00% | ISO `YYYY-MM-DD` |
| 19 | `date_next_list` | `str` | 248,114 | 96.80% | ISO `YYYY-MM-DD` |

> **Schema Gaps Observed:**
> 1. There is **no `date_of_registration` column** in `ddl_odisha_2018.csv`; only the 5 date columns above exist (`date_of_filing`, `date_of_decision`, `date_first_list`, `date_last_list`, `date_next_list`), all formatted as ISO `YYYY-MM-DD` (e.g., `2018-01-10`, `2018-08-03`).
> 2. There are **no `act` or `section` columns** in `ddl_odisha_2018.csv` (`has_act_col=False`, `has_sec_col=False`). `act_key.csv` and `section_key.csv` exist in `keys/` as global DDL reference tables only.

### 1.2 Sample Rows (First 5 Rows)

| ddl_case_id | dist | court | cino | judge_position | female_def | female_pet | fem_adv_def | fem_adv_pet | type | purpose | disp | date_of_filing | date_of_decision | date_first_list | date_last_list | date_next_list |
|:---|---:|---:|:---|:---|:---|:---|---:|---:|---:|---:|---:|:---|:---|:---|:---|:---|
| `11-01-03-204600000012018` | 1 | 3 | `ODCU020000062018` | `chief judicial magistrate` | `0 male` | `-9998 unclear` | -9999 | -9999 | 5981 | 5053.0 | 4 | `2018-01-10` | `2018-08-03` | `2018-01-19` | `2018-08-03` | `2018-08-03` |
| `11-01-03-204600000022018` | 1 | 3 | `ODCU020000172018` | `chief judicial magistrate` | `-9998 unclear` | `-9998 unclear` | -9999 | -9999 | 5981 | 5053.0 | 4 | `2018-01-18` | `2018-06-13` | `2018-01-24` | `2018-06-13` | `2018-06-13` |
| `11-01-03-204600000032018` | 1 | 3 | `ODCU020000192018` | `chief judicial magistrate` | `0 male` | `-9998 unclear` | -9999 | -9999 | 5981 | 2975.0 | 25 | `2018-01-29` | `2018-04-30` | `2018-02-08` | `2018-04-30` | `2018-04-30` |
| `11-01-03-204600000042018` | 1 | 3 | `ODCU020000212018` | `chief judicial magistrate` | `-9998 unclear` | `-9998 unclear` | -9999 | -9999 | 5981 | 5053.0 | 25 | `2018-01-29` | `2018-06-20` | `2018-02-01` | `2018-06-20` | `2018-06-20` |
| `11-01-03-204600000052018` | 1 | 3 | `ODCU020000522018` | `chief judicial magistrate` | `0 male` | `-9998 unclear` | -9999 | -9999 | 5981 | 5053.0 | 25 | `2018-01-30` | `2018-04-11` | `2018-02-08` | `2018-04-11` | `2018-04-11` |

### 1.3 Valid Filing + Decision Date Coverage & Case Lifespan (`decision_date - filing_date`)

| Subset | Total Rows | Both Valid Dates | % Complete |
|:---|---:|---:|---:|
| **All Odisha (`state_code == 11`)** | 256,311 | 60,099 | 23.45% |
| **Khordha / BBSR (`dist_code == 8`)** | 16,432 | 3,387 | 20.61% |
| **Cuttack (`dist_code == 1`)** | 23,115 | 5,195 | 22.47% |
| **Combined Pilot (Khordha + Cuttack)** | 39,547 | 8,582 | 21.70% |

#### Lifespan Distribution (`decision_date - filing_date` in Days)
* **All Odisha (`60,099` paired rows):**
  * **Corrupt / Negative (`< 0` days):** `1,194` rows (raw min: `-240` days) — **must filter out before training**.
  * **Zero-day (`0` days):** `6,345` rows.
  * **Extreme (`> 20` years):** `0` rows.
  * **Non-negative (`>= 0` days) Stats:** Min = `0`, 25th pct = `6.0`, **Median = `23.0`**, **Mean = `91.01`**, **90th pct = `283.0`**, **Max = `980`** days.
* **Pilot Subset — Khordha + Cuttack (`8,582` paired rows):**
  * **Corrupt / Negative (`< 0` days):** `11` rows.
  * **Zero-day (`0` days):** `450` rows.
  * **Non-negative (`>= 0` days) Stats:** **Median = `19.0`**, **Mean = `92.32`**, **90th pct = `320.0`**, **Max = `951`** days.

### 1.4 Top 15 Categorical Values (Joined on `year == 2018`)

#### Top 15 Case Types (`type_name` -> `type_name_key.csv`)
| Rank | `type_name` | Label (`type_name_s`) | Odisha 2018 Count |
|---:|---:|:---|---:|
| 1 | 3026 | `g.r.` | 29,076 |
| 2 | 2260 | `crl.t.` | 12,461 |
| 3 | 7376 | `ui` | 9,692 |
| 4 | 895 | `c.s.` | 9,650 |
| 5 | 7347 | `u.i` | 9,516 |
| 6 | 788 | `blapl` | 8,976 |
| 7 | 106 | `2(a)cc` | 8,765 |
| 8 | 7350 | `u.i.` | 8,273 |
| 9 | 3027 | `g.r. case` | 7,354 |
| 10 | 7345 | `u.c case` | 5,109 |
| 11 | 7346 | `u.c.` | 4,985 |
| 12 | 75 | `1c.c.` | 4,924 |
| 13 | 3259 | `i . c. c` | 4,667 |
| 14 | 3044 | `g.r.case` | 4,439 |
| 15 | 2321 | `cs(i)` | 4,063 |

*(Note: Punctuation/whitespace variants such as `g.r.` / `g.r. case` / `g.r.case` and `ui` / `u.i` / `u.i.` should be normalized in preprocessing.)*

#### Top 15 Purposes / Hearing Stages (`purpose_name` -> `purpose_name_key.csv`)
| Rank | `purpose_name` | Label (`purpose_name_s`) | Odisha 2018 Count |
|---:|---:|:---|---:|
| 1 | 450 | `appearance` | 46,661 |
| 2 | 719 | `appearence` *(typo)* | 36,729 |
| 3 | 4551 | `hearing` | 24,263 |
| 4 | 5877 | `order` | 11,517 |
| 5 | 5851 | `office note` | 9,470 |
| 6 | 3455 | `final form` | 9,390 |
| 7 | `NaN` | *(missing)* | 8,379 |
| 8 | 699 | `appearance.` | 8,164 |
| 9 | 5053 | `judgement` | 6,163 |
| 10 | 5847 | `office check` | 5,767 |
| 11 | 4897 | `hearing.` | 5,406 |
| 12 | 6606 | `removal of defects` | 5,158 |
| 13 | 7183 | `service return` | 4,335 |
| 14 | 1618 | `awated for final form / chargesheet` | 4,204 |
| 15 | 1931 | `charge` | 3,814 |

#### Top 15 Dispositions (`disp_name` -> `disp_name_key.csv`)
| Rank | `disp_name` | Label (`disp_name_s`) | Odisha 2018 Count |
|---:|---:|:---|---:|
| 1 | 27 | `disposition var missing` | 196,239 |
| 2 | 5 | `allowed` | 13,257 |
| 3 | 30 | `fine` | 10,001 |
| 4 | 25 | `disposed` | 7,407 |
| 5 | 49 | `transferred` | 6,614 |
| 6 | 44 | `reject` | 5,997 |
| 7 | 4 | `acquitted` | 4,571 |
| 8 | 43 | `referred to lok adalat` | 2,843 |
| 9 | 23 | `dismissed` | 1,713 |
| 10 | 16 | `compromise` | 1,713 |
| 11 | 33 | `other` | 1,438 |
| 12 | 31 | `judgement` | 1,153 |
| 13 | 18 | `contest-allowed` | 1,055 |
| 14 | 52 | `withdrawn` | 834 |
| 15 | 14 | `committed` | 407 |

#### Top 15 Global Acts & Sections (`act_key.csv` & `section_key.csv`)
*(Reference lookup counts across DDL all-India corpus; `ddl_odisha_2018.csv` has no `act`/`section` foreign-key column.)*

| Rank | Top Acts (`act_s`, `act` ID, global count) | Top Sections (`section_s`, `section` ID, global count) |
|---:|:---|:---|
| 1 | `The Indian Penal Code` (`17353`, 20,900,000) | `138` (`213800`, 3,939,583) |
| 2 | `Code of Criminal Procedure` (`4759`, 8,630,668) | `506` (`1182576`, 2,315,311) |
| 3 | `Motor Vehicles Act` (`10581`, 3,124,278) | `279` (`647330`, 1,527,325) |
| 4 | `Code of Civil Procedure` (`4747`, 2,679,956) | `379` (`965693`, 1,485,923) |
| 5 | `Civil Procedure Code` (`4650`, 1,746,442) | `125` (`132871`, 1,406,763) |
| 6 | `Negotiable Instruments Act` (`11007`, 1,740,873) | `166` (`346623`, 1,162,443) |
| 7 | `CODE OF CIVIL PROCEDURE` (`4069`, 1,341,937) | `.` (`3706`, 948,463) |
| 8 | `I.P.C(Police)` (`7416`, 1,227,504) | `34` (`868951`, 884,152) |
| 9 | `MOTOR VEHICLES ACT` (`9846`, 1,079,427) | `438` (`1088303`, 851,384) |
| 10 | `Motor Vehicle Act` (`10564`, 1,049,607) | `9` (`1345422`, 823,366) |
| 11 | `CODE OF CIVIL PROCEDURE, 1908 (HB)` (`4074`, 990,106) | `307` (`773491`, 797,861) |
| 12 | `Hindu Marriage Act` (`7276`, 909,387) | `420` (`1064270`, 764,195) |
| 13 | `GUJARAT (BOMBAY) PROHIBITION ACT, 1949` (`6748`, 876,446) | `304` (`768685`, 732,819) |
| 14 | `NEGOTIABLE INSTRUMENTS ACT, 1881` (`10809`, 790,884) | `338` (`865403`, 718,934) |
| 15 | `NEGOTIABLE INSTRUMENTS ACT` (`10808`, 780,690) | `177` (`366258`, 703,677) |

---

## 2. Indian Legal Text Dataset Audit (`data/raw/indian_legal/indian_legal_texts.csv`)

* **Columns (`2`):** `Text`, `Summary`
* **Total Rows:** `7,030`
* **Null Counts:** `Text`: `0` | `Summary`: `2`

| Column | Char Min | Char Median | Char Max | Word Min | Word Median | Word Max |
|:---|---:|---:|---:|---:|---:|---:|
| `Text` | 593 | 17,906 | 808,119 | 93 | 3,128.5 | 139,645 |
| `Summary` | 153 | 3,666 | 158,471 | 26 | 638.0 | 27,768 |

> **NLP Modeling Implication:** Median `Text` (`3,128.5` words) exceeds `InLegalBERT`'s 512-token context window (~6x). Even `Summary` (`638` words median) slightly exceeds 512 tokens, so feature extraction should use `Summary` (fallback to `Text` head) with chunked pooling or head+tail token windowing.

### Sample Rows (First 250 Characters)
1. **Row 0:**
   * `Text`: `Appeal No. LXVI of 1949. Appeal from the High Court of judicature, Bombay, in a reference under section 66 of the Indian Income tax Act, 1022. K.M. Munshi (N. P. Nathvani, with him), for the appel lant. ' M.C. Setalvad, Attorney General for India (H....`
   * `Summary`: `The charge created in respect of municipal property tax by section 212 of the City of Bombay Municipal Act, 1888, is an "annual charge not being a capital charge" within the mean ing of section 9 (1) (iv) of the Indian Income tax Act, 199.2, and the ...`
2. **Row 1:**
   * `Text`: `Civil Appeal No.94 of 1949. 107 834 Appeal from a judgment and decree of the High Court of Judi cature at Patna in Appeal from Appellate Decree No. 97 of 1946 (Mannohar Lall and Mukherji JJ.) dated 23rd Decem ber, 1947, confirming the judgment of the...`
   * `Summary`: `An agreement for a lease, which a lease is by the Indian declared to include, must be a document which effects an actual demise and operates as a lease. It must create present and immediate interest in land. Where a litigation between two persons A a...`

---

## 3. Local Model & Workspace State Audit

### 3.1 `models/inlegalbert/` Verification
All 5 required core files are present locally:
* `pytorch_model.bin` (`534,276,705` bytes / ~509.5 MiB)
* `config.json` (`671` bytes)
* `vocab.txt` (`221,793` bytes)
* `tokenizer_config.json` (`516` bytes)
* `special_tokens_map.json` (`112` bytes)

### 3.2 Workspace Files Inventory
* **`src/`**:
  * `src/__init__.py`
  * `src/data/inspect_raw_data.py`
  * `src/ml/verify_inlegalbert.py`
  * Placeholders (`.gitkeep`): `src/agent/.gitkeep`, `src/app/.gitkeep`, `src/data/.gitkeep`, `src/scheduler/.gitkeep`
* **`data/reference/`**: `data/reference/.gitkeep` (empty — ready for Odisha/NALSA rules & court timing tables)
* **`data/processed/`**: `data/processed/.gitkeep` (empty — awaiting Phase 1 preprocessing outputs)
* **`frontend/`**: Exists and builds cleanly (`npm run build` / `tsc -b && vite build` passed with exit code `0`, `2,809` modules transformed in `990ms`).

---

## 4. Key Preprocessing & ML Pipeline Action Items

1. **Filter Corrupt Dates:** Drop `1,194` Odisha (`11` pilot) negative lifespan rows (`decision_date < filing_date`) before training duration/lifespan models.
2. **Normalize Sentinel & Typo Noise:** Convert `-9998 unclear` / `-9999` / `disp_name == 27` (`disposition var missing`) to explicit `NaN` / `UNKNOWN`, and canonicalize duplicate strings in `type_name_s` (`g.r.` / `g.r. case` / `g.r.case`) and `purpose_name_s` (`appearance` / `appearence` / `appearance.`).
3. **Bridge Missing Act/Section Columns in DDL:** Since `ddl_odisha_2018.csv` lacks `act`/`section` columns, derive statutory domain & complexity priors from canonicalized `type_name_s`, `purpose_name_s`, `judge_position`, and `InLegalBERT` embeddings over `indian_legal_texts.csv`.
