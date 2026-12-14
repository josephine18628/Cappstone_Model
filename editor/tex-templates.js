// LaTeX project templates. Each is a set of files (text files are edited collaboratively; `url`
// files are images fetched by the compiler) and the main file to compile.
// - latex-ashesi: Ashesi University applied project / thesis report, the same layout as the Ashesi
//   rich-text template (two title pages, declaration, roman front matter, "Chapter 1:" headings).
// - latex-ieee: an IEEE conference paper with the official IEEEtran class.
// - latex-article: a plain article.
const ORIGIN = "https://kowari.visiostudioworks.com";

const esc = (s) => String(s || "").replace(/([\\{}$&#^_%~])/g, (c) => (c === "\\" ? "\\textbackslash{}" : c === "~" ? "\\textasciitilde{}" : c === "^" ? "\\textasciicircum{}" : "\\" + c));

const ASHESI_MAIN = (name, title, year) => String.raw`% Ashesi University applied project / thesis report
% Compile with pdfLaTeX. Chapters live in chapters/, references in references.bib.
\documentclass[12pt,a4paper,oneside]{report}

\usepackage[T1]{fontenc}
\usepackage{newtxtext,newtxmath}        % Times New Roman look
\usepackage[margin=1in]{geometry}
\usepackage{setspace}
\usepackage{graphicx}
\usepackage{amsmath}
\usepackage{booktabs}
\usepackage{array}
\usepackage{caption}
\usepackage[hidelinks]{hyperref}
\usepackage[nottoc]{tocbibind}
\usepackage{titlesec}
\usepackage{enumitem}

\onehalfspacing
\setlength{\parindent}{0.5in}

% Chapter headings as "Chapter 1: Introduction"
\titleformat{\chapter}[hang]{\normalfont\bfseries\Large}{Chapter \thechapter:}{0.5em}{}
\titlespacing*{\chapter}{0pt}{0pt}{18pt}
\titleformat{\section}{\normalfont\bfseries\large}{\thesection}{0.75em}{}
\titleformat{\subsection}{\normalfont\bfseries}{\thesubsection}{0.75em}{}
\captionsetup{font=small,labelfont=bf,labelsep=colon}

% ----- Your details -----
\newcommand{\projecttitle}{${title}}
\newcommand{\projecttype}{Applied Project}
\newcommand{\degree}{B.Sc. Computer Science}
\newcommand{\department}{Department of Computer Science \& Information Systems}
\newcommand{\award}{Bachelor of Science degree in Computer Science}
\newcommand{\authorname}{${name}}
\newcommand{\submissionyear}{${year}}

\begin{document}

% ----- Title page 1 -----
\begin{titlepage}
  \centering
  \includegraphics[width=2.1in]{ashesi-logo.png}\par\vspace{12pt}
  {\bfseries ASHESI UNIVERSITY\par}
  \vspace{48pt}
  {\bfseries\MakeUppercase{\projecttitle}\par}
  \vspace{48pt}
  {\bfseries\MakeUppercase{\projecttype}\par}
  \degree\par
  \vfill
  \authorname\par
  \submissionyear\par
\end{titlepage}

% ----- Title page 2 -----
\begin{titlepage}
  \centering
  {\bfseries ASHESI UNIVERSITY\par}
  \vspace{48pt}
  {\bfseries\MakeUppercase{\projecttitle}\par}
  \vspace{36pt}
  {\bfseries\MakeUppercase{\projecttype}\par}
  \vspace{12pt}
  \projecttype{} submitted to the \department, Ashesi University, in partial fulfilment of the requirements for the award of \award.\par
  \vfill
  \authorname\par
  \submissionyear\par
\end{titlepage}

% ----- Front matter (roman page numbers) -----
\pagenumbering{roman}
\setcounter{page}{1}

\chapter*{DECLARATION}
\addcontentsline{toc}{chapter}{Declaration}
I hereby declare that this \projecttype{} is the result of my own original work and that no part of it has been presented for another degree in this university or elsewhere.

\vspace{12pt}
\noindent Candidate's Signature: \dotfill\\[6pt]
Candidate's Name: \authorname\\[6pt]
Date: \dotfill

\vspace{24pt}
I hereby declare that preparation and presentation of this \projecttype{} were supervised in accordance with the guidelines on supervision of \projecttype{} laid down by Ashesi University.

\vspace{12pt}
\noindent Supervisor's Signature: \dotfill\\[6pt]
Supervisor's Name: \dotfill\\[6pt]
Date: \dotfill

\chapter*{Abstract}
\addcontentsline{toc}{chapter}{Abstract}
Summarise the problem, what you built or studied, how you did it, and what you found, in about 150--250 words. Write this last.

\vspace{12pt}
\noindent\textbf{Keywords:} keyword one, keyword two, keyword three, keyword four.

\tableofcontents
\listoffigures
\listoftables

\chapter*{List of Abbreviations and Technical Terms}
\addcontentsline{toc}{chapter}{List of Abbreviations and Technical Terms}
\begin{tabular}{>{\bfseries}l l}
  \toprule
  Abbreviation & Meaning \\
  \midrule
  AI  & Artificial Intelligence \\
  API & Application Programming Interface \\
  UI  & User Interface \\
  \bottomrule
\end{tabular}

% ----- Main matter (arabic page numbers from Chapter 1) -----
\clearpage
\pagenumbering{arabic}
\setcounter{page}{1}

\input{chapters/introduction}
\input{chapters/requirements}

% ----- References -----
\bibliographystyle{IEEEtran}
\bibliography{references}

\appendix
\chapter{Draft Elicitation Instruments}
Interview guides, questionnaires and observation checklists.

\end{document}
`;

const ASHESI_INTRO = String.raw`\chapter{Introduction}
Open with two or three sentences on the problem and why it matters. Chapters, sections, figures and tables are numbered automatically.

\section{Background}
Context the reader needs: the domain, the current situation, and key facts with citations \cite{example2024}.

\section{Problem Definition and Context}
\subsection{Problem Statement and Proposed Solution}
State the specific problem in one paragraph, then the solution you propose.

\section{Aim, Objectives, and Significance}
\subsection{Aim}
One sentence: what the project sets out to achieve.

\subsection{Specific Objectives}
\begin{enumerate}[label=O\arabic*:]
  \item First objective.
  \item Second objective.
  \item Third objective.
\end{enumerate}

\subsection{Significance}
Who benefits and how.

\section{Review of Literature and Related Works}
Group the literature by theme, compare related systems, and end with the research gap.

\begin{figure}[ht]
  \centering
  \fbox{\parbox{0.6\textwidth}{\centering\vspace{30pt}Your conceptual framework diagram\vspace{30pt}}}
  \caption{Conceptual framework: literature strands and the system layers they inform.}
  \label{fig:framework}
\end{figure}

\section{Scope and Limitations}
What the project covers and what it deliberately leaves out.

\section{Contributions and End Product}
What you will hand in: the system, the study, and the report.
`;

const ASHESI_REQ = String.raw`\chapter{Requirements}
Explain how requirements will be gathered, analysed and validated.

\section{Requirements Elicitation Plan}
\begin{table}[ht]
  \centering
  \caption{Requirements elicitation plan.}
  \label{tab:elicitation}
  \begin{tabular}{l l l}
    \toprule
    Method & Participants & Purpose \\
    \midrule
    Interviews & 5 teachers & Understand current practice \\
    Survey & 40 students & Measure needs at scale \\
    \bottomrule
  \end{tabular}
\end{table}

\section{Key Stakeholders}
\section{Use Case Analysis}
\section{System Requirements}
\subsection{Functional Requirements}
\subsection{Non-Functional Requirements}
\section{Proposed System}
\section{Ethics}
Who could be affected, what approval you need, and how you will protect participants and their data.
`;

const BIB = String.raw`% Add your references here (BibTeX). Cite them with \cite{key}.
@article{example2024,
  author  = {Mensah, Ama and Boateng, Kofi},
  title   = {An Example Article Title},
  journal = {Journal of Example Studies},
  volume  = {12},
  number  = {3},
  pages   = {45--67},
  year    = {2024},
  doi     = {10.0000/example.2024}
}

@inproceedings{example2023,
  author    = {Owusu, Esi},
  title     = {An Example Conference Paper},
  booktitle = {Proceedings of the Example Conference},
  pages     = {1--8},
  year      = {2023}
}
`;

const IEEE_MAIN = (name, title) => String.raw`% IEEE conference paper (IEEEtran). Compile with pdfLaTeX.
\documentclass[conference]{IEEEtran}
\IEEEoverridecommandlockouts
\usepackage{cite}
\usepackage{amsmath,amssymb,amsfonts}
\usepackage{graphicx}
\usepackage{textcomp}
\usepackage{xcolor}
\usepackage{booktabs}

\begin{document}

\title{${title}}

\author{\IEEEauthorblockN{${name}}
\IEEEauthorblockA{\textit{Department of Computer Science} \\
\textit{Ashesi University}\\
Berekuso, Ghana \\
your.email@ashesi.edu.gh}
}

\maketitle

\begin{abstract}
State the problem, your approach, and the main result in 150--250 words.
\end{abstract}

\begin{IEEEkeywords}
keyword one, keyword two, keyword three
\end{IEEEkeywords}

\section{Introduction}
Motivate the problem and state your contributions \cite{example2024}.

\section{Related Work}
Summarise the closest work and what it leaves open \cite{example2023}.

\section{Method}
\subsection{Data}
\subsection{Approach}
Equations are numbered automatically:
\begin{equation}
  \mathrm{WER} = \frac{S + D + I}{N}
  \label{eq:wer}
\end{equation}

\section{Results}
\begin{table}[htbp]
  \caption{Results}
  \label{tab:results}
  \centering
  \begin{tabular}{lcc}
    \toprule
    Model & WER (\%) & Latency (ms) \\
    \midrule
    Baseline & 32.1 & 120 \\
    Ours & \textbf{24.6} & 95 \\
    \bottomrule
  \end{tabular}
\end{table}

\section{Conclusion}
What you found, its limits, and future work.

\section*{Acknowledgment}
Thank the people and funders who helped.

\bibliographystyle{IEEEtran}
\bibliography{references}

\end{document}
`;

const ARTICLE_MAIN = (name, title) => String.raw`\documentclass[11pt,a4paper]{article}
\usepackage[T1]{fontenc}
\usepackage{lmodern}
\usepackage[margin=1in]{geometry}
\usepackage{graphicx}
\usepackage{amsmath}
\usepackage[hidelinks]{hyperref}

\title{${title}}
\author{${name}}
\date{\today}

\begin{document}
\maketitle

\section{Introduction}
Start writing here. Cite with \cite{example2024}.

\bibliographystyle{plain}
\bibliography{references}

\end{document}
`;

export const TEX_TEMPLATES = {
  "latex-ashesi": {
    name: "Ashesi report (LaTeX)",
    description: "Ashesi University applied project / thesis layout: title pages, declaration, roman front matter, \"Chapter 1:\" headings, references.",
    main: "main.tex",
    files: (o) => ({
      "main.tex": ASHESI_MAIN(esc(o.name), esc(o.title || "Project title: a short, specific description"), o.year || new Date().getFullYear()),
      "chapters/introduction.tex": ASHESI_INTRO,
      "chapters/requirements.tex": ASHESI_REQ,
      "references.bib": BIB,
      "ashesi-logo.png": { url: `${ORIGIN}/assets/images/docs/ashesi-logo.png` },
    }),
  },
  "latex-ieee": {
    name: "IEEE conference paper (LaTeX)",
    description: "Two-column IEEE format with the official IEEEtran class: title, authors, abstract, index terms, numbered sections, IEEE references.",
    main: "main.tex",
    files: (o) => ({ "main.tex": IEEE_MAIN(esc(o.name), esc(o.title || "Paper Title")), "references.bib": BIB }),
  },
  "latex-article": {
    name: "Blank article (LaTeX)",
    description: "A plain LaTeX article with a bibliography.",
    main: "main.tex",
    files: (o) => ({ "main.tex": ARTICLE_MAIN(esc(o.name), esc(o.title || "Untitled")), "references.bib": BIB }),
  },
};

export const isLatexTemplate = (t) => Object.prototype.hasOwnProperty.call(TEX_TEMPLATES, t);
