package com.slowatcoding.finio.ui.screens.onboarding

import androidx.activity.compose.BackHandler
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.toRoute
import com.slowatcoding.finio.core.data.COLOR_PALETTE
import com.slowatcoding.finio.core.data.loadSampleData
import com.slowatcoding.finio.core.js.nowInstant
import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.model.AccountType
import com.slowatcoding.finio.core.model.TrackingMode
import com.slowatcoding.finio.core.store.NewAccount
import com.slowatcoding.finio.core.util.MAX_NAME_LENGTH
import com.slowatcoding.finio.core.util.cleanText
import com.slowatcoding.finio.core.util.getErrorMessage
import com.slowatcoding.finio.core.util.stripLeading
import com.slowatcoding.finio.di.appContainer
import com.slowatcoding.finio.ui.common.financeStore
import com.slowatcoding.finio.ui.components.ButtonIcon
import com.slowatcoding.finio.ui.components.ButtonSize
import com.slowatcoding.finio.ui.components.ButtonVariant
import com.slowatcoding.finio.ui.components.FinioButton
import com.slowatcoding.finio.ui.components.FinioTextField
import com.slowatcoding.finio.ui.components.NumberPad
import com.slowatcoding.finio.ui.icons.LucideIcons
import com.slowatcoding.finio.ui.navigation.FinioNavigator
import com.slowatcoding.finio.ui.navigation.LocalFinioNavigator
import com.slowatcoding.finio.ui.navigation.Routes
import com.slowatcoding.finio.ui.screens.auth.ForgotPasswordScreen
import com.slowatcoding.finio.ui.screens.auth.LoginScreen
import com.slowatcoding.finio.ui.screens.auth.RegisterScreen
import com.slowatcoding.finio.ui.screens.auth.ResetPasswordScreen
import com.slowatcoding.finio.ui.screens.auth.VerifyOtpScreen
import com.slowatcoding.finio.ui.screens.legal.PrivacyScreen
import com.slowatcoding.finio.ui.screens.legal.TermsScreen
import com.slowatcoding.finio.ui.screens.settings.CloudRestore
import com.slowatcoding.finio.ui.screens.settings.ImportPreview
import com.slowatcoding.finio.ui.screens.settings.ImportPreviewDialog
import com.slowatcoding.finio.ui.screens.settings.PassphraseRequiredError
import com.slowatcoding.finio.ui.screens.settings.SecretDialogError
import com.slowatcoding.finio.ui.screens.settings.rememberBackupFilePicker
import com.slowatcoding.finio.ui.theme.FinioShapes
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.FinioType
import com.slowatcoding.finio.ui.theme.cssShadow
import kotlin.math.abs
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

private data class AccountTypeOption(val value: AccountType, val label: String, val icon: String, val vector: ImageVector)

private val ACCOUNT_TYPES = listOf(
    AccountTypeOption(AccountType.Savings, "Savings", "piggy-bank", LucideIcons.PiggyBank),
    AccountTypeOption(AccountType.Cash, "Cash", "banknote", LucideIcons.Banknote),
    AccountTypeOption(AccountType.Credit, "Credit card", "credit-card", LucideIcons.CreditCard),
)

private enum class Step { Name, Mode, Account, Balance, Restore, AnotherDevice }

private data class ModeOption(val value: TrackingMode, val title: String, val description: String)

private val MODES = listOf(
    ModeOption(TrackingMode.Full, "Track everything", "Accounts with balances, net worth, cash-flow forecast and card dues."),
    ModeOption(TrackingMode.Transactions, "Just track transactions", "Record your income and spending and see where your money goes. No balances to maintain."),
)

/**
 * Port of web/src/components/onboarding/Onboarding.tsx — the first-run wizard: name → mode →
 * first account → opening balance (full mode only), rendered by the shell instead of the app while
 * `settings.onboardedAt` is unset. Every step past the name is skippable, the first one offers "I
 * have a backup", and the account step offers the deterministic sample data.
 * Finishing just stamps `onboardedAt`; the gate lifts by itself — nothing navigates.
 */
@Composable
fun OnboardingScreen() {
    // Signing in to fetch a cloud backup needs the account screens, and the app's own graph isn't
    // there yet. This small one has the wizard where the Dashboard would be, so a screen that
    // finishes with "go Home" comes back to it.
    val navController = rememberNavController()
    val navigator = remember(navController) { FinioNavigator(navController) }
    CompositionLocalProvider(LocalFinioNavigator provides navigator) {
        NavHost(
            navController,
            startDestination = Routes.Dashboard,
            enterTransition = { EnterTransition.None },
            exitTransition = { ExitTransition.None },
        ) {
            composable<Routes.Dashboard> { OnboardingWizard(navigator) }
            composable<Routes.Login> { LoginScreen(navigator) }
            composable<Routes.Register> { RegisterScreen(navigator) }
            composable<Routes.VerifyOtp> { VerifyOtpScreen(navigator, it.toRoute<Routes.VerifyOtp>().email) }
            composable<Routes.ForgotPassword> { ForgotPasswordScreen(navigator) }
            composable<Routes.ResetPassword> { ResetPasswordScreen(navigator, it.toRoute<Routes.ResetPassword>().email) }
            composable<Routes.Privacy> { PrivacyScreen(navigator) }
            composable<Routes.Terms> { TermsScreen(navigator) }
        }
    }
}

@Composable
private fun OnboardingWizard(nav: FinioNavigator) {
    val store = financeStore()
    val colors = FinioTheme.colors

    var step by rememberSaveable { mutableStateOf(Step.Name) }
    var name by rememberSaveable { mutableStateOf("") }
    var trackingMode by rememberSaveable { mutableStateOf(TrackingMode.Full) }
    var accountName by rememberSaveable { mutableStateOf("") }
    var accountType by rememberSaveable { mutableStateOf(AccountType.Savings) }
    var balance by rememberSaveable { mutableStateOf("") }
    // The account's tint comes from its type; the stored colour is just a default.
    val color = COLOR_PALETTE[0]

    // Transactions-only mode keeps no balances, so it never asks for one.
    // Signed in before setting up: they went to get their cloud backup.
    val auth by appContainer().auth.state.collectAsStateWithLifecycle()
    // Unless they signed in for "I use Finio on another device": the step is in saved state.
    // Keyed on who is signed in, not on the token: renewing it must not move the user.
    LaunchedEffect(auth.isSignedIn, auth.user?.id) { if (auth.isSignedIn && step != Step.AnotherDevice) step = Step.Restore }

    // "I use Finio on another device" is offered only when the server has sync.
    val availability = appContainer().sync.availability
    val syncAvailable by availability.state.collectAsStateWithLifecycle()
    LaunchedEffect(step == Step.Name) { if (step == Step.Name) availability.refresh() }

    // Sync turned on here only counts if that path is finished. Left half-way (Back, or the app was
    // closed), it goes off before anything else is set up, or sample data would reach every device.
    val coordinator = appContainer().sync.coordinator
    val syncState by coordinator.state.collectAsStateWithLifecycle()
    LaunchedEffect(step != Step.AnotherDevice, syncState.fileOn) {
        if (step != Step.AnotherDevice && syncState.fileOn) coordinator.turnOff()
    }

    val steps = (Step.entries - Step.Restore - Step.AnotherDevice).filter { it != Step.Balance || trackingMode != TrackingMode.Transactions }
    val trimmedName = cleanText(name, MAX_NAME_LENGTH)
    val trimmedAccountName = cleanText(accountName, MAX_NAME_LENGTH)

    // This callback registers after the keyboard's own back callback (it only enables on step
    // 2), so it would win over it: let back close the keyboard first, as it does everywhere else.
    @OptIn(ExperimentalLayoutApi::class)
    val imeVisible = WindowInsets.isImeVisible
    val focusManager = LocalFocusManager.current
    BackHandler(enabled = step != Step.Name) {
        if (imeVisible) focusManager.clearFocus(force = true)
        else step = when (step) {
            Step.Balance -> Step.Account
            Step.Account -> Step.Mode
            else -> Step.Name
        }
    }

    fun completeOnboarding() {
        store.updateSettings {
            it.copy(userName = trimmedName.ifEmpty { "there" }, trackingMode = trackingMode, onboardedAt = nowInstant().toIso())
        }
    }

    fun finish(withAccount: Boolean) {
        if (withAccount && trimmedAccountName.isNotEmpty()) {
            val opening = balance.toDoubleOrNull()?.takeIf { it.isFinite() && trackingMode == TrackingMode.Full } ?: 0.0
            store.addAccount(
                NewAccount(
                    name = trimmedAccountName,
                    type = accountType,
                    color = color,
                    icon = ACCOUNT_TYPES.find { it.value == accountType }?.icon ?: "landmark",
                    // A credit card's "balance" is money owed, so it starts negative.
                    balance = if (accountType == AccountType.Credit) -abs(opening) else opening,
                ),
            )
        }
        completeOnboarding()
    }

    // A few months of realistic data, so a first look isn't an empty dashboard.
    fun loadSample() {
        // The mode goes in first so the sample's transactions are posted under the right rules.
        store.updateSettings { it.copy(trackingMode = trackingMode) }
        loadSampleData(store.sampleDataActions())
        // The EMIs, installments and bills the sample's rules already owe belong to its history.
        store.processRecurring()
        completeOnboarding()
    }

    Box(
        Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            Modifier.verticalScroll(rememberScrollState()).widthIn(max = 384.dp).fillMaxWidth().padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(24.dp),
        ) {
            // Progress
            if (step != Step.Restore && step != Step.AnotherDevice) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                steps.forEach { s ->
                    Box(
                        Modifier
                            .weight(1f)
                            .height(4.dp)
                            .clip(FinioShapes.full)
                            .then(
                                if (steps.indexOf(s) <= steps.indexOf(step)) Modifier.background(FinioTheme.brushes.gradPrimary)
                                else Modifier.background(colors.muted),
                            ),
                    )
                }
            }

            when (step) {
                Step.Name -> StepColumn {
                    Heading("Welcome to Finio", "Everything stays on this device. Let’s start with your name.")
                    Column {
                        FieldCaption("What should we call you?")
                        val focus = remember { FocusRequester() }
                        LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
                        FinioTextField(
                            value = name,
                            onValueChange = { name = stripLeading(it).take(MAX_NAME_LENGTH) },
                            modifier = Modifier.focusRequester(focus),
                            placeholder = "Your name",
                            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next),
                            keyboardActions = KeyboardActions(onNext = { if (trimmedName.isNotEmpty()) step = Step.Mode }),
                        )
                    }
                    FinioButton(
                        "Continue",
                        onClick = { step = Step.Mode },
                        modifier = Modifier.fillMaxWidth(),
                        size = ButtonSize.Lg,
                        enabled = trimmedName.isNotEmpty(),
                        trailingIcon = LucideIcons.ArrowRight,
                    )
                    FinioButton(
                        onClick = {
                            focusManager.clearFocus(force = true)
                            step = Step.Restore
                        },
                        modifier = Modifier.fillMaxWidth(),
                        variant = ButtonVariant.Ghost,
                        size = ButtonSize.Sm,
                    ) {
                        ButtonIcon(LucideIcons.History, tint = colors.primary)
                        Text("I have a backup", color = colors.primary, maxLines = 1)
                    }
                    if (syncAvailable == true) {
                        FinioButton(
                            onClick = {
                                focusManager.clearFocus(force = true)
                                step = Step.AnotherDevice
                            },
                            modifier = Modifier.fillMaxWidth(),
                            variant = ButtonVariant.Ghost,
                            size = ButtonSize.Sm,
                        ) {
                            ButtonIcon(LucideIcons.Smartphone, tint = colors.primary)
                            Text("I use Finio on another device", color = colors.primary, maxLines = 1)
                        }
                    }
                }

                Step.AnotherDevice -> StepColumn {
                    Heading("Get your data", "Sign in, then enter your passphrase. Your data downloads to this device.")
                    AnotherDeviceStep(name = trimmedName, onSignIn = { nav.navigate(Routes.Login) }, onBack = { step = Step.Name })
                }

                Step.Restore -> StepColumn {
                    Heading("Restore your backup", "You’ll see what’s in it before anything is added.")
                    RestoreStep(onSignIn = { nav.navigate(Routes.Login) }, onBack = { step = Step.Name })
                }

                Step.Mode -> StepColumn {
                    Heading("How will you use Finio?", "You can switch any time in Settings — nothing is lost either way.")
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        MODES.forEach { option ->
                            ModeCard(option, selected = trackingMode == option.value, onClick = { trackingMode = option.value })
                        }
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        FinioButton(
                            "Continue",
                            onClick = { step = Step.Account },
                            modifier = Modifier.fillMaxWidth(),
                            size = ButtonSize.Lg,
                            trailingIcon = LucideIcons.ArrowRight,
                        )
                        FinioButton("Back", onClick = { step = Step.Name }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = LucideIcons.ArrowLeft)
                    }
                }

                Step.Account -> StepColumn {
                    val tracker = trackingMode == TrackingMode.Transactions
                    Heading(
                        if (tracker) "Add a payment source" else "Add your first account",
                        if (tracker) "Where your spending comes from — a bank, a card or cash. No balance needed."
                        else "A bank account, a card, or just the cash in your wallet.",
                    )
                    Column {
                        FieldCaption("Account name")
                        val focus = remember { FocusRequester() }
                        LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
                        FinioTextField(
                            value = accountName,
                            onValueChange = { accountName = stripLeading(it).take(MAX_NAME_LENGTH) },
                            modifier = Modifier.focusRequester(focus),
                            placeholder = "e.g. HDFC Savings",
                            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Done),
                        )
                    }
                    Column {
                        FieldCaption("Type")
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            ACCOUNT_TYPES.chunked(3).forEach { row ->
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    row.forEach { option ->
                                        TypeTile(
                                            option = option,
                                            selected = accountType == option.value,
                                            onClick = { accountType = option.value },
                                            modifier = Modifier.weight(1f),
                                        )
                                    }
                                }
                            }
                        }
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        FinioButton(
                            if (tracker) "Start tracking" else "Continue",
                            onClick = { if (tracker) finish(withAccount = true) else step = Step.Balance },
                            modifier = Modifier.fillMaxWidth(),
                            size = ButtonSize.Lg,
                            enabled = trimmedAccountName.isNotEmpty(),
                            trailingIcon = if (tracker) null else LucideIcons.ArrowRight,
                        )
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            FinioButton("Back", onClick = { step = Step.Mode }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = LucideIcons.ArrowLeft)
                            FinioButton("Skip for now", onClick = { finish(withAccount = false) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
                        }
                        FinioButton(
                            onClick = ::loadSample,
                            modifier = Modifier.fillMaxWidth(),
                            variant = ButtonVariant.Ghost,
                            size = ButtonSize.Sm,
                        ) {
                            ButtonIcon(LucideIcons.Sparkles, tint = colors.primary)
                            Text("Explore with sample data instead", color = colors.primary, maxLines = 1)
                        }
                    }
                }

                Step.Balance -> StepColumn {
                    val credit = accountType == AccountType.Credit
                    Heading(
                        if (credit) "How much do you owe?" else "What’s in it right now?",
                        if (credit) "The current outstanding balance on $trimmedAccountName. You can change it later."
                        else "The opening balance for $trimmedAccountName. You can change it later.",
                    )
                    NumberPad(value = balance, onValueChange = { balance = it })
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        FinioButton("Start tracking", onClick = { finish(withAccount = true) }, modifier = Modifier.fillMaxWidth(), size = ButtonSize.Lg)
                        FinioButton("Back", onClick = { step = Step.Account }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = LucideIcons.ArrowLeft)
                    }
                }
            }
        }
    }
}

/**
 * Port of RestoreStep.tsx: a file, or the cloud account. Same preview and same `applyImport` as
 * Settings; importing one completes the setup.
 */
@Composable
private fun RestoreStep(onSignIn: () -> Unit, onBack: () -> Unit) {
    val container = appContainer()
    val store = financeStore()
    val colors = FinioTheme.colors
    val scope = rememberCoroutineScope()
    val auth by container.auth.state.collectAsStateWithLifecycle()
    val signedIn = !auth.token.isNullOrEmpty()
    var preview by remember { mutableStateOf<ImportPreview?>(null) }
    var busy by remember { mutableStateOf(false) }
    var askPassphrase by remember { mutableStateOf(false) }
    var passphrase by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    val pickFile = rememberBackupFilePicker { preview = it }

    fun fromCloud() {
        if (!signedIn) {
            onSignIn()
            return
        }
        if (busy || (askPassphrase && passphrase.isEmpty())) return
        busy = true
        error = null
        scope.launch {
            try {
                val backup = CloudRestore.fetchCloudBackup(container, null, passphrase.takeIf { askPassphrase })
                preview = ImportPreview(backup, "Latest cloud backup", fromCloud = true)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (e is PassphraseRequiredError && !askPassphrase) askPassphrase = true
                else error = getErrorMessage(e, "Couldn't get your backup")
            } finally {
                busy = false
            }
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        FinioButton(
            "Choose a backup file",
            onClick = pickFile,
            modifier = Modifier.fillMaxWidth(),
            variant = ButtonVariant.Outline,
            size = ButtonSize.Lg,
            enabled = !busy,
            leadingIcon = LucideIcons.FileJson,
        )
        if (askPassphrase) {
            Column {
                FieldCaption("Backup passphrase")
                val focus = remember { FocusRequester() }
                LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
                FinioTextField(
                    value = passphrase,
                    onValueChange = { passphrase = it },
                    modifier = Modifier.focusRequester(focus),
                    enabled = !busy,
                    visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done, autoCorrectEnabled = false),
                    keyboardActions = KeyboardActions(onDone = { fromCloud() }),
                )
                Text(
                    "This backup is encrypted. Enter the passphrase you chose for it.",
                    Modifier.padding(top = 6.dp),
                    style = FinioType.caption,
                    color = colors.mutedForeground,
                )
            }
        }
        FinioButton(
            when {
                busy -> "Getting your backup…"
                signedIn -> "Use my cloud backup"
                else -> "Sign in to the cloud"
            },
            onClick = ::fromCloud,
            modifier = Modifier.fillMaxWidth(),
            variant = ButtonVariant.Outline,
            size = ButtonSize.Lg,
            enabled = !busy && !(askPassphrase && passphrase.isEmpty()),
            leadingIcon = LucideIcons.Cloud,
        )
        SecretDialogError(error)
        FinioButton("Back", onClick = onBack, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = LucideIcons.ArrowLeft)
    }

    preview?.let { p ->
        ImportPreviewDialog(
            p,
            onDismiss = { preview = null },
            firstRun = true,
            onImported = {
                store.updateSettings {
                    it.copy(userName = it.userName.ifEmpty { "there" }, onboardedAt = it.onboardedAt ?: nowInstant().toIso())
                }
            },
        )
    }
}

@Composable
private fun StepColumn(content: @Composable () -> Unit) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(20.dp)) { content() }
}

@Composable
private fun Heading(title: String, description: String) {
    val colors = FinioTheme.colors
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(title, Modifier.semantics { heading() }, style = FinioType.pageTitle, color = colors.foreground)
        Text(description, style = FinioType.body, color = colors.mutedForeground)
    }
}

/** `<Label className="mb-1.5 block text-xs font-medium">` — foreground, unlike the muted FieldLabel. */
@Composable
private fun FieldCaption(text: String) {
    Text(text, Modifier.padding(bottom = 6.dp), style = FinioType.label, color = FinioTheme.colors.foreground)
}

@Composable
private fun ModeCard(option: ModeOption, selected: Boolean, onClick: () -> Unit) {
    val colors = FinioTheme.colors
    val shape = FinioShapes.md
    val title = if (selected) FinioTheme.colors.onPrimaryFill else colors.foreground
    val body = if (selected) FinioTheme.colors.onPrimaryFill.copy(alpha = 0.9f) else colors.mutedForeground
    Column(
        Modifier
            .fillMaxWidth()
            .clip(shape)
            .then(if (selected) Modifier.background(FinioTheme.brushes.gradPrimary) else Modifier.background(colors.card))
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                role = Role.RadioButton,
                onClick = onClick,
            )
            .semantics { this.selected = selected }
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text(option.title, style = FinioType.bodyMedium, color = title)
        Text(option.description, style = FinioType.caption, color = body)
    }
}

@Composable
private fun TypeTile(option: AccountTypeOption, selected: Boolean, onClick: () -> Unit, modifier: Modifier) {
    val colors = FinioTheme.colors
    val shape = FinioShapes.sm
    val content = if (selected) FinioTheme.colors.onPrimaryFill else colors.mutedForeground
    Column(
        modifier
            .then(if (selected) Modifier.cssShadow(shape, FinioTheme.shadows.sm) else Modifier)
            .clip(shape)
            .then(if (selected) Modifier.background(FinioTheme.brushes.gradPrimary) else Modifier.background(colors.card))
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                role = Role.RadioButton,
                onClick = onClick,
            )
            .semantics { this.selected = selected }
            .padding(horizontal = 8.dp, vertical = 12.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Icon(option.vector, null, Modifier.size(16.dp), tint = content)
        Text(option.label, style = FinioType.label, color = content, maxLines = 1)
    }
}
