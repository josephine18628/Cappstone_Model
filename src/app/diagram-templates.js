// Diagram starters for capstone reports, drawn by Kroki. Shared by the Resources page and the editor.
window.KowariDiagramTemplates = [
  {
    id: "flowchart", name: "Flowchart", type: "mermaid", hint: "Steps and decisions in a process",
    source: `flowchart TD
    A[Student opens Kowari] --> B{Has a project idea?}
    B -- Yes --> C[Search related papers]
    B -- No --> D[Explore idea suggestions]
    D --> C
    C --> E[Write proposal]
    E --> F[Supervisor review]
    F -- Changes --> E
    F -- Approved --> G[Build and test]`,
  },
  {
    id: "usecase", name: "Use case diagram", type: "plantuml", hint: "Who uses the system and for what",
    source: `@startuml
left to right direction
actor Student
actor Supervisor
rectangle "Capstone System" {
  usecase "Submit proposal" as UC1
  usecase "Track milestones" as UC2
  usecase "Review submission" as UC3
  usecase "Give feedback" as UC4
}
Student --> UC1
Student --> UC2
Supervisor --> UC3
Supervisor --> UC4
UC3 .> UC4 : <<include>>
@enduml`,
  },
  {
    id: "sequence", name: "Sequence diagram", type: "mermaid", hint: "Messages between parts over time",
    source: `sequenceDiagram
    actor S as Student
    participant A as Web app
    participant API as API
    participant DB as Database
    S->>A: Upload report
    A->>API: POST /reports
    API->>DB: Save file details
    DB-->>API: OK
    API-->>A: 201 Created
    A-->>S: "Report uploaded"`,
  },
  {
    id: "architecture", name: "System architecture", type: "d2", hint: "Components and how they connect",
    source: `direction: right
users: Students & supervisors {shape: person}
app: Web app {
  ui: Pages
  api: API
}
db: Database {shape: cylinder}
store: File storage {shape: stored_data}
ai: Language model {shape: hexagon}

users -> app.ui: HTTPS
app.ui -> app.api
app.api -> db: SQL
app.api -> store: files
app.api -> ai: prompts`,
  },
  {
    id: "c4", name: "C4 context diagram", type: "c4plantuml", hint: "The system in its environment",
    source: `@startuml
!include <C4/C4_Context>
Person(student, "Student", "Final-year student")
Person(supervisor, "Supervisor", "Lecturer guiding projects")
System(system, "Capstone Platform", "Plans, researches and writes capstone projects")
System_Ext(email, "Email service", "Sends notifications")
Rel(student, system, "Uses")
Rel(supervisor, system, "Reviews work in")
Rel(system, email, "Sends emails through")
@enduml`,
  },
  {
    id: "er", name: "Entity relationship", type: "mermaid", hint: "Data and how records relate",
    source: `erDiagram
    STUDENT ||--o{ PROJECT : owns
    PROJECT ||--|{ MILESTONE : has
    PROJECT }o--o{ SUPERVISOR : "is supervised by"
    STUDENT {
        string id PK
        string name
        string email
    }
    PROJECT {
        string id PK
        string title
        string stage
    }
    MILESTONE {
        string id PK
        date due
        boolean done
    }`,
  },
  {
    id: "schema", name: "Database schema", type: "dbml", hint: "Tables, columns and keys",
    source: `Table users {
  id uuid [pk]
  name varchar
  email varchar [unique]
  created_at timestamp
}

Table projects {
  id uuid [pk]
  owner_id uuid [ref: > users.id]
  title varchar
  stage varchar
}

Table milestones {
  id uuid [pk]
  project_id uuid [ref: > projects.id]
  title varchar
  due_date date
}`,
  },
  {
    id: "class", name: "Class diagram", type: "mermaid", hint: "Classes, fields and methods",
    source: `classDiagram
    class User {
        +String id
        +String name
        +login()
    }
    class Student {
        +String programme
        +submitProposal()
    }
    class Supervisor {
        +String department
        +review(Proposal p)
    }
    class Proposal {
        +String title
        +Status status
    }
    User <|-- Student
    User <|-- Supervisor
    Student "1" --> "*" Proposal : writes`,
  },
  {
    id: "state", name: "State diagram", type: "mermaid", hint: "States something moves through",
    source: `stateDiagram-v2
    [*] --> Draft
    Draft --> Submitted: submit
    Submitted --> InReview: supervisor opens
    InReview --> Draft: changes requested
    InReview --> Approved: approve
    Approved --> [*]`,
  },
  {
    id: "gantt", name: "Project timeline", type: "mermaid", hint: "Gantt chart of your schedule",
    source: `gantt
    title Capstone timeline
    dateFormat YYYY-MM-DD
    section Research
    Literature review     :a1, 2027-01-11, 21d
    Requirements          :a2, after a1, 14d
    section Build
    Design                :b1, after a2, 10d
    Implementation        :b2, after b1, 35d
    Testing               :b3, after b2, 14d
    section Write-up
    Report and defence    :c1, after b3, 21d`,
  },
  {
    id: "dataflow", name: "Data flow diagram", type: "graphviz", hint: "How data moves through a system",
    source: `digraph DFD {
  rankdir=LR;
  node [fontname="Helvetica", fontsize=11];
  Student [shape=box];
  Supervisor [shape=box];
  P1 [label="1.0\\nManage proposals", shape=ellipse];
  P2 [label="2.0\\nReview work", shape=ellipse];
  D1 [label="D1 | Proposals", shape=record];
  Student -> P1 [label="proposal"];
  P1 -> D1 [label="save"];
  D1 -> P2 [label="proposal"];
  P2 -> Supervisor [label="for review"];
  Supervisor -> P2 [label="feedback"];
  P2 -> Student [label="feedback"];
}`,
  },
  {
    id: "mindmap", name: "Mind map", type: "mermaid", hint: "Brainstorm a topic",
    source: `mindmap
  root((Capstone idea))
    Problem
      Who is affected
      Why it matters
    Solution
      Features
      Technology
    Research
      Related work
      Data sources
    Evaluation
      Metrics
      User testing`,
  },
  {
    id: "chart", name: "Bar chart", type: "vegalite", hint: "Chart results from your study",
    source: `{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Survey responses",
  "data": {"values": [
    {"answer": "Very useful", "count": 42},
    {"answer": "Useful", "count": 31},
    {"answer": "Neutral", "count": 12},
    {"answer": "Not useful", "count": 5}
  ]},
  "mark": {"type": "bar", "cornerRadiusEnd": 4},
  "encoding": {
    "y": {"field": "answer", "type": "nominal", "sort": null, "title": null},
    "x": {"field": "count", "type": "quantitative", "title": "Responses"}
  }
}`,
  },
  { id: "blank", name: "Blank", type: "mermaid", hint: "Start from scratch in any language", source: "flowchart LR\n    A --> B" },
];

// Language references, linked from the editor
window.KowariDiagramDocs = {
  mermaid: "https://mermaid.js.org/intro/", plantuml: "https://plantuml.com/", c4plantuml: "https://github.com/plantuml-stdlib/C4-PlantUML",
  graphviz: "https://graphviz.org/doc/info/lang.html", d2: "https://d2lang.com/tour/intro", dbml: "https://dbml.dbdiagram.io/docs/",
  erd: "https://github.com/BurntSushi/erd", nomnoml: "https://www.nomnoml.com/", bpmn: "https://www.bpmn.io/", vegalite: "https://vega.github.io/vega-lite/",
  wavedrom: "https://wavedrom.com/tutorial.html", svgbob: "https://github.com/ivanceras/svgbob", excalidraw: "https://excalidraw.com/",
};
