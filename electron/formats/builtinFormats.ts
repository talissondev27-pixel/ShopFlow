import type { VideoFormatBlueprint } from '../../src/shared/types.ts';

const SEEDED_AT = '2026-01-01T00:00:00.000Z';

export function getBuiltinFormats(): VideoFormatBlueprint[] {
  return [
    {
      schemaVersion: 1,
      slug: 'pov-demonstracao-multi-cena',
      name: 'POV Demonstração Multi-Cena',
      category: 'pov_produto',
      description:
        'Formato de alta retenção com 4 cortes rápidos em primeira pessoa (POV) focado em utilidade, uso real, funcionamento e resultado imediato.',
      totalDurationSec: 11.0,
      cutRhythmSummary: '4 cortes rápidos (~2.0s–3.5s cada), ritmo dinâmico de demonstração direta.',
      audioStyle: 'Narração TTS PT-BR rápida e direta + som ambiente leve opcional.',
      scriptSkeleton:
        'Hook de praticidade (0–2.5s): "Isso aqui resolveu meu maior problema em segundos..." → Quantidade/Como usar (2.5–4.5s): "Olha como é simples: só colocar..." → Benefício visual (4.5–7.5s): "Quando aciona, funciona sozinho e sem bagunça." → CTA preço (7.5–11s): "Tá com preço ótimo no carrinho laranja, garante o seu antes de acabar."',
      captionStyle:
        'Legenda curta central-inferior em destaque (2–4 palavras por bloco), fonte bold branca com contorno preto e palavra-chave em amarelo.',
      isBuiltin: true,
      createdAt: SEEDED_AT,
      updatedAt: SEEDED_AT,
      scenes: [
        {
          id: 'pov-scene-01-hook',
          order: 1,
          role: 'hook',
          title: 'Hook — Produto na mão',
          takeHint: 'unboxing',
          targetDurationSec: 2.5,
          suggestedVeoDuration: 6,
          cameraAngle: 'POV primeira pessoa levemente inclinada para baixo (45°)',
          settingTemplate:
            'Ambiente doméstico brasileiro bem iluminado com luz natural de janela (bancada clara ou mesa de madeira fosca), fundo limpo e real.',
          handsAction: 'Segurar e apresentar o {{PRODUCT}} {{COLOR}} em destaque próximo à lente.',
          motionDescription:
            'As mãos entram com o produto em destaque e fazem uma leve inclinação para mostrar o acabamento real em luz natural.',
          imagePromptTemplate:
            'Candid raw iPhone vertical 9:16 first-person POV smartphone photo. STRICTLY FACELESS HANDS-ONLY FRAME (only forearms and two realistic hands visible, zero face, zero head). Holding 1 real {{COLOR}} {{PRODUCT}} prominently centered in the foreground over a clean bright Brazilian home countertop in soft morning window daylight. Match the exact shape, proportions, finish, and details from the attached product photo. Material and build notes: {{FABRIC}}. {{EXTRAS}} Natural unretouched skin texture, authentic handheld depth of field, slight lens grain, no text, no logos, no watermarks, no studio flash.',
          videoPromptTemplate:
            'Veo 3.1 - Lite [Lower Priority] | Vertical 9:16 | 6s | Single continuous shot. OPENING FRAME: Use the attached approved image as the exact opening frame. MOTION: Calm natural first-person POV presentation; both hands hold the {{COLOR}} {{PRODUCT}} steady and gently tilt it slightly left and right so natural daylight catches the real surface texture and details. {{FABRIC}} {{EXTRAS}} CAMERA: Subtle handheld smartphone micro-drift, real-time speed, zero cuts, zero transitions. AUDIO: Completely silent video, no speech, no music, no SFX. CONSTRAINTS: Strictly faceless hands-only throughout, exactly two realistic hands with natural fingers, no text, no logos, no warping.',
        },
        {
          id: 'pov-scene-02-uso',
          order: 2,
          role: 'uso',
          title: 'Aplicação / Uso',
          takeHint: 'detalhe_cos_bolso',
          targetDurationSec: 2.0,
          suggestedVeoDuration: 6,
          cameraAngle: 'Close-up 45° focado na interação das mãos com o produto',
          settingTemplate:
            'Mesma bancada/superfície doméstica iluminada por janela lateral, mantendo continuidade visual do hook.',
          handsAction: 'Preparar, abrir, abastecer ou posicionar o {{PRODUCT}} {{COLOR}} para uso real.',
          motionDescription:
            'A mão esquerda estabiliza o produto enquanto a mão direita demonstra o passo simples de preparação ou aplicação.',
          imagePromptTemplate:
            'Candid raw iPhone vertical 9:16 close-up POV hands-only photo. STRICTLY FACELESS (only two natural forearms and hands entering from bottom/sides). Close action shot showing the {{COLOR}} {{PRODUCT}} resting securely on a clean everyday Brazilian home surface while one hand opens, positions, or prepares it for real use. Exact fidelity to the attached reference product photo. Material and construction: {{FABRIC}}. {{EXTRAS}} Soft natural window daylight, realistic shadows, authentic unretouched skin texture, slight smartphone grain, no text, no captions, no watermarks.',
          videoPromptTemplate:
            'Veo 3.1 - Lite [Lower Priority] | Vertical 9:16 | 6s | Single continuous shot. OPENING FRAME: Use the attached approved image as the exact opening frame. MOTION: One hand holds the {{COLOR}} {{PRODUCT}} firmly in place while the other hand smoothly performs the simple setup or application gesture at natural real-time speed. {{FABRIC}} {{EXTRAS}} CAMERA: Close handheld smartphone angle, single unbroken take, zero cuts. AUDIO: Completely silent video, no speech, no music, no SFX. CONSTRAINTS: Strictly faceless hands-only, accurate five-finger anatomy, preserve exact product color and shape, no text, no overlays.',
        },
        {
          id: 'pov-scene-03-acionamento',
          order: 3,
          role: 'acionamento',
          title: 'Acionamento / Processo',
          takeHint: 'detalhe_cos_bolso',
          targetDurationSec: 3.0,
          suggestedVeoDuration: 6,
          cameraAngle: 'Ângulo próximo lateral-frontal acompanhando o funcionamento',
          settingTemplate:
            'Mesmo ambiente doméstico realista em uso real, luz natural suave destacando textura e movimento.',
          handsAction: 'Acionar botão/mecanismo ou conduzir a ação principal do {{PRODUCT}} {{COLOR}}.',
          motionDescription:
            'O dedo pressiona ou aciona o produto e a câmera acompanha o mecanismo funcionando de forma fluida e contínua.',
          imagePromptTemplate:
            'Candid raw iPhone vertical 9:16 close-up action photo. STRICTLY FACELESS HANDS-ONLY FRAME (no face, no head, no torso face). Focused on the {{COLOR}} {{PRODUCT}} during active operation on the same clean bright Brazilian home surface. One realistic hand actively triggers the button, latch, nozzle, or core mechanism of the product to clearly prove how it works. Match the exact reference product shape, finish, and {{COLOR}} shade. Details: {{FABRIC}}. {{EXTRAS}} Natural daylight, authentic candid smartphone texture, zero AI glow, no text, no logos, no watermarks.',
          videoPromptTemplate:
            'Veo 3.1 - Lite [Lower Priority] | Vertical 9:16 | 6s | Single continuous shot. OPENING FRAME: Use the attached approved image as the exact opening frame. MOTION: Real-time smooth demonstration as the hand activates the {{COLOR}} {{PRODUCT}} and lets the core working process play out clearly in front of the lens with steady control. {{FABRIC}} {{EXTRAS}} CAMERA: Steady close handheld framing, zero jump cuts, zero zoom jumps. AUDIO: Completely silent video, no speech, no music, no SFX. CONSTRAINTS: Strictly faceless, exact same product color and geometry, realistic hands and physics, no text or watermarks.',
        },
        {
          id: 'pov-scene-04-resultado',
          order: 4,
          role: 'resultado',
          title: 'Prova Visual / Resultado',
          takeHint: 'frente',
          targetDurationSec: 3.5,
          suggestedVeoDuration: 6,
          cameraAngle: 'Plano médio-próximo frontal levemente elevado mostrando o antes/depois final',
          settingTemplate:
            'Mesma bancada/canto limpo e organizado com luz natural valorizando o resultado final.',
          handsAction: 'Exibir o resultado final pronto ao lado do {{PRODUCT}} {{COLOR}} com gesto de aprovação sutil.',
          motionDescription:
            'Leve movimento de afastamento ou inclinação natural revelando o resultado limpo e satisfatório junto ao produto.',
          imagePromptTemplate:
            'Candid raw iPhone vertical 9:16 result showcase photo. STRICTLY FACELESS (hands-only or cropped strictly below chin, zero face or head). Clean bright Brazilian home setting showing the finished satisfying result right beside the {{COLOR}} {{PRODUCT}} in crisp natural morning window light. Exact garment/product fidelity from the attached reference photo. Material and quality details: {{FABRIC}}. {{EXTRAS}} Unretouched realistic smartphone photo, natural shadows, subtle grain, no text, no watermarks, no graphic overlays.',
          videoPromptTemplate:
            'Veo 3.1 - Lite [Lower Priority] | Vertical 9:16 | 6s | Single continuous shot. OPENING FRAME: Use the attached approved image as the exact opening frame. MOTION: Subtle natural handheld movement highlighting the clean finished result next to the {{COLOR}} {{PRODUCT}}, with one hand gently gesturing or holding the product steady to confirm quality and finish before settling calmly. {{FABRIC}} {{EXTRAS}} CAMERA: Single continuous real-time take, zero cuts, zero transitions. AUDIO: Completely silent video, no speech, no music, no SFX. CONSTRAINTS: Strictly faceless throughout, natural hand anatomy, no text, no logos, no watermarks.',
        },
      ],
    },
    {
      schemaVersion: 1,
      slug: 'moda-faceless-multi-cor',
      name: 'Moda Faceless Multi-Cor',
      category: 'moda_faceless_multicor',
      description:
        'Estrutura rápida de moda sem rosto (queixo para baixo) com 5 takes padronizados para alternar cores no mesmo ritmo e maximizar conversão.',
      totalDurationSec: 6.5,
      cutRhythmSummary: '5 cortes rápidos (1.0s–1.5s cada), ideais para repetir em várias cores.',
      audioStyle: 'Trilha em alta no TikTok ou locução curta de caimento e tecido.',
      scriptSkeleton:
        'Legenda/Fala curta: "Olha esse caimento real do {{PRODUCT}} 👇 • Tecido encorpado e nada transparente • Disponível nas cores mais lindas • Link no carrinho laranja."',
      captionStyle:
        'Texto minimalista no topo ou centro-baixo indicando cor/tamanho, fundo translúcido suave.',
      isBuiltin: true,
      createdAt: SEEDED_AT,
      updatedAt: SEEDED_AT,
      scenes: [
        {
          id: 'moda-scene-01-unboxing',
          order: 1,
          role: 'unboxing',
          title: 'Unboxing / Zip-lock',
          takeHint: 'unboxing',
          targetDurationSec: 1.5,
          suggestedVeoDuration: 6,
          cameraAngle: 'Topo/45° sobre mesa clara mostrando abertura do saquinho',
          settingTemplate:
            'Quarto/closet brasileiro minimalista claro com luz natural lateral suave e mesa/bancada neutra fosca.',
          handsAction: 'Abrir o zip-lock translúcido e levantar um canto dobrado da peça.',
          motionDescription:
            'Uma mão segura o saquinho firme enquanto a outra puxa a borda da peça dobrada para mostrar cor e tecido.',
          imagePromptTemplate:
            'EDIT THE FIRST ATTACHED IMAGE for room lighting, color grade, and skin tone, using the second attached image as the exact real garment reference ({{COLOR}} {{PRODUCT}}). HIGH 45-DEGREE TABLETOP UNBOXING SHOT: vertical 9:16 handheld smartphone photo over a clean light matte table. STRICTLY FACELESS HANDS-ONLY FRAME (only forearms and two hands, zero face, zero head, zero neck, zero eyes). Centered sits 1 clear frosted zip-lock garment bag partially unzipped revealing 1 neatly folded {{COLOR}} {{PRODUCT}}. Left hand steadies the bag; right hand lifts one folded corner showing weave and thickness. Fabric notes: {{FABRIC}}. {{EXTRAS}} Raw unretouched iPhone realism, visible skin texture, natural daylight, no text, no logos, no watermarks.',
          videoPromptTemplate:
            'Veo 3.1 - Lite [Lower Priority] | Vertical 9:16 | 6s | Single continuous shot. OPENING FRAME: Use the attached approved image as the exact opening frame. MOTION: Calm steady hands-only unboxing; left hand holds the clear frosted zip-lock bag flat while right hand opens the top edge further and gently lifts one folded corner of the {{COLOR}} {{PRODUCT}} to reveal real fabric texture and drape in natural daylight. {{FABRIC}} {{EXTRAS}} CAMERA: Real-time handheld look, zero cuts. AUDIO: Completely silent video. CONSTRAINTS: Strictly faceless hands-only, strictly 1 color per clip, exactly two natural hands, no text or watermarks.',
        },
        {
          id: 'moda-scene-02-frente',
          order: 2,
          role: 'frente',
          title: 'Frente — Elástico e Caimento',
          takeHint: 'frente',
          targetDurationSec: 1.2,
          suggestedVeoDuration: 6,
          cameraAngle: 'Plano médio-inteiro frontal reto (queixo até os pés)',
          settingTemplate:
            'Parede branca/bege fosca e piso de madeira clara em luz natural lateral da manhã.',
          handsAction: 'Leve toque no cós/elástico ou quadril para evidenciar ajuste e caimento.',
          motionDescription:
            'Pequena transferência de peso e toque rápido e natural no cós para mostrar elasticidade sem esconder a costura.',
          imagePromptTemplate:
            'EDIT THE FIRST ATTACHED IMAGE: keep the exact faceless base model body proportions, skin tone, hair color, hair length, lower-body clothing, lighting, and neutral bedroom/dressing corner from the FIRST image, dressing her strictly in the real {{COLOR}} {{PRODUCT}} from the SECOND image. IDENTITY & HAIR LOCK (CRITICAL): The FIRST image is the ONLY reference for the person, hair, skin, body, lower-body outfit, and room; the SECOND image is STRICTLY A GARMENT-ONLY REFERENCE — NEVER copy the model, hair color (e.g. blonde), hairstyle, skin tone, body, jewelry, or background from the second photo. STRAIGHT-ON FRONT TRY-ON SHOT: vertical 9:16 static tripod smartphone framing strictly cropped below the chin (collarbone to ankles/feet). STRICTLY FACELESS (zero head, chin tip, face, lips, nose, eyes). Natural relaxed standing posture showing full front cut, rise, length, and drape; right hand lightly near waistband/hip, left arm relaxed beside body. Fabric notes: {{FABRIC}}. {{EXTRAS}} Candid unretouched raw iPhone photo, realistic skin pores, soft morning window light, no text, no logos, no watermarks.',
          videoPromptTemplate:
            'Veo 3.1 - Lite [Lower Priority] | Vertical 9:16 | 6s | Single continuous shot. OPENING FRAME: Use the attached approved image as the exact opening frame. MOTION: Standing straight toward the camera, she shifts weight subtly while her right hand gently touches and slightly stretches the waistband of the {{COLOR}} {{PRODUCT}} to show elasticity and fit, then returns her hand calmly beside her hip. {{FABRIC}} {{EXTRAS}} CAMERA: Static real-time smartphone shot, single unbroken take, zero cuts. AUDIO: Completely silent video. CONSTRAINTS: Strictly faceless below the chin throughout, strictly 1 color per clip, natural anatomy, no text or logos.',
        },
        {
          id: 'moda-scene-03-perfil',
          order: 3,
          role: 'perfil',
          title: 'Perfil — Silhueta 3/4',
          takeHint: 'perfil',
          targetDurationSec: 1.3,
          suggestedVeoDuration: 6,
          cameraAngle: 'Perfil lateral 90° (queixo até os pés)',
          settingTemplate:
            'Mesmo canto neutro e iluminação natural suave da manhã para consistência entre cores.',
          handsAction: 'Braço próximo levemente recuado para deixar costura lateral livre.',
          motionDescription:
            'Giro lento e contínuo de perfil 90° para ângulo frontal 3/4 valorizando a silhueta.',
          imagePromptTemplate:
            'EDIT THE FIRST ATTACHED IMAGE: keep the exact faceless base model body proportions, skin tone, hair color, hair length, lower-body clothing, lighting, and neutral room setting from the FIRST image, wearing the exact {{COLOR}} {{PRODUCT}} from the SECOND image. IDENTITY & HAIR LOCK (CRITICAL): The FIRST image is the ONLY reference for the person, hair, skin, body, lower-body outfit, and room; the SECOND image is STRICTLY A GARMENT-ONLY REFERENCE — NEVER copy the model, hair color (e.g. blonde), hairstyle, skin tone, body, jewelry, or background from the second photo. STRAIGHT-ON SIDE PROFILE TRY-ON SHOT: vertical 9:16 static tripod smartphone framing strictly cropped below the chin (collarbone/shoulders down to ankles/feet). STRICTLY FACELESS (zero head, zero face, zero jaw profile). Turned 90 degrees showing side silhouette, contour, rise, drape, and side seam; near arm relaxed slightly back so garment edge stays unobstructed. Fabric notes: {{FABRIC}}. {{EXTRAS}} Candid raw iPhone photo realism, soft side daylight, no beauty filter, no text, no watermarks.',
          videoPromptTemplate:
            'Veo 3.1 - Lite [Lower Priority] | Vertical 9:16 | 6s | Single continuous shot. OPENING FRAME: Use the attached approved image as the exact opening frame. MOTION: Starting from the exact side profile, she performs one calm slow quarter-turn toward a front three-quarter angle showcasing the side silhouette, contour, and natural fabric movement of the {{COLOR}} {{PRODUCT}}. {{FABRIC}} {{EXTRAS}} CAMERA: Single continuous real-time take, zero cuts, zero zoom jumps. AUDIO: Completely silent video. CONSTRAINTS: Strictly faceless below the chin throughout, strictly 1 color per clip, no extra limbs, no text or watermarks.',
        },
        {
          id: 'moda-scene-04-detalhe',
          order: 4,
          role: 'detalhe',
          title: 'Close Detalhe / Alça / Cós',
          takeHint: 'detalhe_cos_bolso',
          targetDurationSec: 1.0,
          suggestedVeoDuration: 6,
          cameraAngle: 'Close-up vertical (costelas até meio da coxa)',
          settingTemplate:
            'Mesma luz lateral natural evidenciando costura, textura do tecido e acabamento real.',
          handsAction: 'Mão esquerda apoia o bolso/lateral e mão direita puxa levemente o cós, alça ou dobra do tecido.',
          motionDescription:
            'Dedos deslizam pelo acabamento e testam suavemente a elasticidade/densidade do tecido.',
          imagePromptTemplate:
            'EDIT THE FIRST ATTACHED IMAGE: keep exact model skin tone, hair color, hair length, lower-body clothing, room lighting, and color grade from the FIRST image, wearing the exact {{COLOR}} {{PRODUCT}} from the SECOND image. IDENTITY & HAIR LOCK (CRITICAL): The FIRST image is the ONLY reference for the person, hair, skin, body, and room; the SECOND image is STRICTLY A GARMENT-ONLY REFERENCE — NEVER copy hair color (e.g. blonde), hairstyle, skin tone, or person from the second photo. CLOSE-UP DETAIL SHOT: vertical 9:16 smartphone framing from lower chest/ribs down to mid-thighs focusing tightly on waistband, strap, stitching, pocket edge, and fabric weave. STRICTLY FACELESS (zero head, face, neck, eyes). Left hand rests lightly near pocket/edge while right hand gently touches and slightly pulls the fabric fold/waistband to show quality and natural stretch. Fabric notes: {{FABRIC}}. {{EXTRAS}} Unretouched raw iPhone realism, sharp weave detail, natural shadows, no text, no logos, no watermarks.',
          videoPromptTemplate:
            'Veo 3.1 - Lite [Lower Priority] | Vertical 9:16 | 6s | Single continuous shot. OPENING FRAME: Use the attached approved image as the exact opening frame. MOTION: Close real-time demonstration as her fingers gently smooth the detail area and softly stretch the waistband or fabric fold of the {{COLOR}} {{PRODUCT}} to display thickness, stitching density, and natural drape. {{FABRIC}} {{EXTRAS}} CAMERA: Subtle handheld smartphone steadiness, zero cuts. AUDIO: Completely silent video. CONSTRAINTS: Strictly faceless throughout, accurate five-finger hands, strictly 1 color per clip, no text or watermarks.',
        },
        {
          id: 'moda-scene-05-costas',
          order: 5,
          role: 'costas',
          title: 'Costas — Acabamento',
          takeHint: 'costas',
          targetDurationSec: 1.5,
          suggestedVeoDuration: 6,
          cameraAngle: 'Plano médio-inteiro de costas (ombros/nuca até os pés)',
          settingTemplate:
            'Mesmo canto neutro e iluminação natural suave da manhã.',
          handsAction: 'Braços relaxados levemente afastados do quadril para não cobrir a peça.',
          motionDescription:
            'Pequeno giro de costas para 3/4 traseiro mostrando caimento e acabamento posterior.',
          imagePromptTemplate:
            'EDIT THE FIRST ATTACHED IMAGE: keep exact faceless base model proportions, skin tone, hair color, hair length, lower-body clothing, lighting, and neutral room setting from the FIRST image, wearing the exact {{COLOR}} {{PRODUCT}} from the SECOND image. IDENTITY & HAIR LOCK (CRITICAL): The FIRST image is the ONLY reference for the person, hair, skin, body, lower-body outfit, and room; the SECOND image is STRICTLY A GARMENT-ONLY REFERENCE — NEVER copy the model, hair color (e.g. blonde), hairstyle, skin tone, body, jewelry, or background from the second photo. STRAIGHT-ON BACK TRY-ON SHOT: vertical 9:16 tripod smartphone framing strictly cropped below the back of the neck/upper shoulders down to ankles/feet. STRICTLY FACELESS (zero head, zero face, zero turned cheek, zero eyes). Facing directly away from camera in natural stance showing full rear fit, waistband, seams, pockets, and hem drape; both arms hang relaxed slightly away from hips. Fabric notes: {{FABRIC}}. {{EXTRAS}} Raw unretouched iPhone realism, natural shadows, no text, no logos, no watermarks.',
          videoPromptTemplate:
            'Veo 3.1 - Lite [Lower Priority] | Vertical 9:16 | 6s | Single continuous shot. OPENING FRAME: Use the attached approved image as the exact opening frame. MOTION: Starting from straight-back view, she makes one gentle slow turn to a soft rear three-quarter angle letting natural window light move across the rear seams and drape of the {{COLOR}} {{PRODUCT}}. {{FABRIC}} {{EXTRAS}} CAMERA: Single unbroken real-time shot, zero cuts, zero transitions. AUDIO: Completely silent video. CONSTRAINTS: Strictly faceless below neck/shoulders, strictly 1 color per clip, natural anatomy, no text or watermarks.',
        },
      ],
    },
    {
      schemaVersion: 1,
      slug: 'espelho-faceless-continuo',
      name: 'Espelho Faceless Contínuo',
      category: 'espelho_continuo',
      description:
        'Formato orgânico estilo provador/espelho em casa com apenas 2 takes contínuos (frente→perfil e detalhe+giro 3/4), sem locução.',
      totalDurationSec: 9.5,
      cutRhythmSummary: '2 takes longos e orgânicos (5.0s + 4.5s), sensação de vídeo caseiro autêntico.',
      audioStyle: 'Silencioso / apenas música tendência do TikTok com legenda curta na tela.',
      scriptSkeleton:
        'Somente legenda na tela (sem narração): "Quando o {{PRODUCT}} veste perfeitamente no corpo ✨ Caimento impecável • Link no carrinho laranja."',
      captionStyle:
        'Frase única minimalista no topo-centro com fundo escuro translúcido suave e fonte limpa.',
      isBuiltin: true,
      createdAt: SEEDED_AT,
      updatedAt: SEEDED_AT,
      scenes: [
        {
          id: 'espelho-scene-01-frente-perfil',
          order: 1,
          role: 'espelho_frente',
          title: 'Frente → Perfil no espelho',
          takeHint: 'frente',
          targetDurationSec: 5.0,
          suggestedVeoDuration: 6,
          cameraAngle: 'Espelho vertical de corpo inteiro (abaixo do queixo até os pés)',
          settingTemplate:
            'Quarto brasileiro clean com espelho de corpo inteiro encostado na parede clara, piso de madeira natural e cortina leve em luz do dia.',
          handsAction: 'Celular posicionado na altura do peito/queixo ocultando o rosto naturalmente ou enquadramento cortado abaixo do queixo.',
          motionDescription:
            'Em pé diante do espelho, inicia de frente e faz um giro calmo para perfil mostrando caimento, comprimento e fluidez.',
          imagePromptTemplate:
            'Candid raw iPhone vertical 9:16 bedroom mirror try-on photo. STRICTLY FACELESS framing cropped strictly below the chin down to the ankles/feet (ZERO face, ZERO eyes, ZERO head visible). Wearing the exact real {{COLOR}} {{PRODUCT}} from the attached reference photo inside a bright clean Brazilian bedroom in front of a simple floor mirror with warm-white wall, light oak wood floor, and soft natural morning daylight from the side. Natural relaxed posture showing full front fit and silhouette. Fabric and construction details: {{FABRIC}}. {{EXTRAS}} Authentic unretouched smartphone mirror texture, slight grain, realistic skin texture, no readable labels, no text, no watermarks.',
          videoPromptTemplate:
            'Veo 3.1 - Lite [Lower Priority] | Vertical 9:16 | 6s | Single continuous shot. OPENING FRAME: Use the attached approved image as the exact opening frame. MOTION: Calm natural mirror try-on movement; standing relaxed facing the mirror in the {{COLOR}} {{PRODUCT}}, she shifts weight slightly and slowly turns from front view toward a crisp side profile to reveal real fit, rise, and fabric fall in natural daylight. {{FABRIC}} {{EXTRAS}} CAMERA: Steady authentic handheld smartphone feel, single unbroken continuous take, zero cuts. AUDIO: Completely silent video, no speech, no music, no SFX. CONSTRAINTS: Strictly faceless below the chin throughout, strictly 1 color per clip, realistic hands and proportions, no text or watermarks.',
        },
        {
          id: 'espelho-scene-02-detalhe-giro',
          order: 2,
          role: 'espelho_giro',
          title: 'Detalhe + Giro 3/4',
          takeHint: 'perfil',
          targetDurationSec: 4.5,
          suggestedVeoDuration: 6,
          cameraAngle: 'Espelho médio-inteiro em ângulo 3/4 (abaixo do queixo até tornozelos)',
          settingTemplate:
            'Mesmo quarto claro e espelho de corpo inteiro com luz natural contínua.',
          handsAction: 'Mão livre alisa suavemente a lateral/cós ou segura uma pequena dobra do tecido enquanto gira 3/4.',
          motionDescription:
            'Um toque rápido no tecido/caimento seguido de um giro leve 3/4 mostrando movimento e acabamento real.',
          imagePromptTemplate:
            'Candid raw iPhone vertical 9:16 bedroom mirror try-on photo, three-quarter angle. STRICTLY FACELESS framing strictly below the chin down to ankles/feet (zero head, zero face, zero eyes). Wearing the exact real {{COLOR}} {{PRODUCT}} from the attached reference photo in the same clean bright Brazilian bedroom mirror corner with soft morning daylight. One hand gently touches the waistband, side seam, or fabric drape to show texture and natural fit. Material notes: {{FABRIC}}. {{EXTRAS}} Raw candid smartphone look, realistic shadows and skin texture, slight lens grain, no beauty filter, no text, no logos, no watermarks.',
          videoPromptTemplate:
            'Veo 3.1 - Lite [Lower Priority] | Vertical 9:16 | 6s | Single continuous shot. OPENING FRAME: Use the attached approved image as the exact opening frame. MOTION: Calm natural movement in front of the mirror as her hand softly brushes and slightly lifts a fold of the {{COLOR}} {{PRODUCT}} to display real drape and texture, followed by a smooth slow three-quarter turn back toward center. {{FABRIC}} {{EXTRAS}} CAMERA: Authentic steady real-time take, zero cuts, zero transitions. AUDIO: Completely silent video, no speech, no music, no SFX. CONSTRAINTS: Strictly faceless below the chin throughout, strictly 1 color per clip, natural anatomy, no text or watermarks.',
        },
      ],
    },
    {
      schemaVersion: 1,
      slug: 'espelho-1-take-giro-8s',
      name: 'Espelho 1 Take — Giro + Perna 8s',
      category: 'espelho_continuo',
      description:
        'Formato mais econômico e viral: apenas 1 imagem inicial gerada no Nano Banana e 1 único clipe contínuo de 8s no Veo 3.1 (frente → toque na peça → giro de perfil dobrando a perna → mão na cintura → pose 3/4).',
      totalDurationSec: 8.0,
      cutRhythmSummary: '1 único plano contínuo de 8.0s (zero cortes, 1 geração de imagem + 1 vídeo por cor).',
      audioStyle: 'Silencioso / música tendência do TikTok com emoji ou legenda mínima.',
      scriptSkeleton:
        'Somente emoji/legenda curta na tela (sem narração): "✨😍 • {{PRODUCT}} • Link no carrinho laranja"',
      captionStyle:
        'Emoji pequeno ou frase mínima discreta no centro, sem poluir o caimento da peça.',
      isBuiltin: true,
      createdAt: SEEDED_AT,
      updatedAt: SEEDED_AT,
      scenes: [
        {
          id: 'espelho-1take-scene-01-full',
          order: 1,
          role: 'espelho_continuo',
          title: 'Plano Único — Frente → Perfil + Perna (8s)',
          takeHint: 'frente',
          targetDurationSec: 8.0,
          suggestedVeoDuration: 8,
          cameraAngle: 'Plano inteiro frontal em frente à cortina/espelho de provador (queixo aos pés)',
          settingTemplate:
            'Provador minimalista ou quarto claro com cortina bege neutra ao fundo, piso claro fosco e iluminação natural suave.',
          handsAction:
            'Mão direita abre levemente a fenda/barra lateral, depois sobe ajeitando o cabelo e apoia na cintura; mão esquerda segura celular na altura do queixo (sem mostrar o rosto).',
          motionDescription:
            'Coreografia contínua de 8s: frente parada → leve ajuste/toque na peça → giro de perfil dobrando a perna para trás mostrando o calçado → mão no cabelo e cintura → pose 3/4 final.',
          imagePromptTemplate:
            'EDIT THE FIRST ATTACHED IMAGE: keep the exact faceless base model body proportions, skin tone, hair color, hair length, footwear, lighting, and neutral fitting-room/bedroom setting from the FIRST image, dressing her strictly in the real {{COLOR}} {{PRODUCT}} from the SECOND image. IDENTITY & HAIR LOCK (CRITICAL): The FIRST image is the ONLY reference for the person, hair, skin, body, jewelry, shoes, and background; the SECOND image is STRICTLY A GARMENT-ONLY REFERENCE — NEVER copy the model, hair color (e.g. blonde), hairstyle, skin tone, body shape, or background from the second photo. FULL-LENGTH MIRROR FITTING-ROOM SHOT: vertical 9:16 candid raw iPhone photo cropped strictly below the chin down to the feet/shoes. STRICTLY FACELESS (zero head, zero face, zero eyes). Standing straight facing the camera in a natural confident posture showing the full silhouette, cut, length, and drape of the {{COLOR}} {{PRODUCT}}. Right hand relaxed beside the hip/hem; neutral light-beige curtain or bright bedroom wall softly behind her. Fabric notes: {{FABRIC}}. {{EXTRAS}} Authentic unretouched smartphone realism, natural soft daylight, real skin pores, slight lens grain, no beauty filter, no text, no logos, no watermarks.',
          videoPromptTemplate:
            'Veo 3.1 - Lite [Lower Priority] | Vertical 9:16 | 8s | Single continuous shot. OPENING FRAME: Use the attached approved image as the exact opening frame. CHOREOGRAPHY (exact smooth real-time sequence over 8 seconds): (0s–1.5s) Starts standing straight facing forward, subtle natural weight shift; (1.5s–3.0s) her right hand gently grips and lightly pulls the side slit, hem, or edge of the {{COLOR}} {{PRODUCT}} to show drape and movement; (3.0s–4.5s) she smoothly turns 90 degrees into a clean side profile and playfully bends one knee back raising the heel slightly to showcase length, silhouette, and footwear; (4.5s–6.0s) she lowers her foot, brushes her hair gently back with her right hand, and rests that hand naturally on her waist; (6.0s–8.0s) she shifts her front knee subtly forward into a relaxed three-quarter closing pose showing fabric flow and fit. {{FABRIC}} {{EXTRAS}} CAMERA: Steady authentic handheld mirror smartphone feel, ONE single unbroken continuous take, zero cuts, zero transitions. AUDIO: Completely silent video, no speech, no voiceover, no music, no SFX. CONSTRAINTS: Strictly faceless below the chin throughout, strictly 1 color per clip, realistic five-finger anatomy, preserve exact garment details and background continuity, no text or watermarks.',
        },
      ],
    },
  ];
}
